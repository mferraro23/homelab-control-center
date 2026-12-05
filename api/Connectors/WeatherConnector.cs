using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Connectors;

public record WeatherSummary(
    string EntityId,
    string Condition, // HA's condition: "sunny", "partlycloudy", "rainy", "clear-night"...
    double? Temperature,
    string? TemperatureUnit, // "°F" or "°C", whatever HA is set to
    double? ApparentTemperature, // "feels like", when the integration reports it
    int? Humidity, // percent
    double? WindSpeed,
    string? WindSpeedUnit,
    IReadOnlyList<WeatherDay> Days); // today first; empty if HA wouldn't give a forecast

public record WeatherDay(
    DateTimeOffset Date,
    string? Condition,
    double? High,
    double? Low,
    int? PrecipitationChance); // percent; Met.no doesn't report it, so often null

// The weather for the board, from a weather entity Home Assistant already has, so no
// new account or API key. Two calls to HA:
//   GET  /api/states/<entity>                              → now (condition, temperature...)
//   POST /api/services/weather/get_forecasts?return_response → the next few days
// Weather changes slowly, so it's fetched every 10 minutes, not every poll.
public class WeatherConnector(
    IHttpClientFactory httpFactory,
    IOptions<HomeAssistantOptions> options,
    TimeProvider time,
    ILogger<WeatherConnector>? logger = null) : IDataSource
{
    public static readonly TimeSpan MaxAge = TimeSpan.FromMinutes(10);

    private WeatherSummary? _last;
    private DateTimeOffset _fetchedAt = DateTimeOffset.MinValue;
    private string? _entityId; // found once when WeatherEntity isn't set
    private bool _forecastWarned;

    public string Key => "weather";
    public string DisplayName => "Weather";
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(options.Value.BaseUrl) && !string.IsNullOrWhiteSpace(options.Value.Token);

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var now = time.GetUtcNow();
        if (_last is not null && now - _fetchedAt < MaxAge) return _last;

        var http = httpFactory.CreateClient(HomeAssistantConnector.HttpClientName);
        var entityId = await EntityIdAsync(http, ct);

        using var request = Authorized(HttpMethod.Get, $"api/states/{entityId}");
        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            _entityId = null; // look again next time, in case it was renamed
            throw new SourceException($"Home Assistant has no entity called {entityId}. Check HomeAssistant__WeatherEntity.");
        }
        response.EnsureSuccessStatusCode();
        var state = await response.Content.ReadFromJsonAsync<JsonObject>(ct) ?? throw new JsonException("Empty response");

        _last = Parse(state, await ForecastAsync(http, entityId, ct));
        _fetchedAt = now;
        return _last;
    }

    private async Task<string> EntityIdAsync(HttpClient http, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(options.Value.WeatherEntity)) return options.Value.WeatherEntity;
        if (_entityId is not null) return _entityId;

        using var request = Authorized(HttpMethod.Get, "api/states");
        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();
        var states = await response.Content.ReadFromJsonAsync<JsonArray>(ct) ?? throw new JsonException("Empty response");

        _entityId = states
            .Select(s => s?["entity_id"]?.GetValue<string>())
            .Where(id => id is not null && id.StartsWith("weather.", StringComparison.Ordinal))
            .Order(StringComparer.Ordinal)
            // forecast_home is the one HA makes for the home location; prefer it.
            .OrderByDescending(id => id == "weather.forecast_home")
            .FirstOrDefault()
            ?? throw new SourceException(
                "Home Assistant has no weather entity. Add one (Settings → Devices & services → Add integration → Met.no).");
        return _entityId;
    }

    // The daily forecast. Optional: if HA is too old for return_response (before
    // 2024.8) or the integration has no daily forecast, the board shows today's
    // weather without highs and lows rather than nothing.
    private async Task<JsonArray?> ForecastAsync(HttpClient http, string entityId, CancellationToken ct)
    {
        try
        {
            using var request = Authorized(HttpMethod.Post, "api/services/weather/get_forecasts?return_response");
            request.Content = JsonContent.Create(new { entity_id = entityId, type = "daily" });
            using var response = await http.SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            var body = await response.Content.ReadFromJsonAsync<JsonObject>(ct);
            return body?["service_response"]?[entityId]?["forecast"] as JsonArray;
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException)
        {
            if (!_forecastWarned)
            {
                logger?.LogWarning(ex, "Home Assistant wouldn't give a daily forecast for {Entity}", entityId);
                _forecastWarned = true;
            }
            return null;
        }
    }

    public static WeatherSummary Parse(JsonObject state, JsonArray? forecast)
    {
        var attributes = state["attributes"] as JsonObject ?? [];
        var days = (forecast ?? [])
            .OfType<JsonObject>()
            .Select(day => DateTimeOffset.TryParse(day["datetime"]?.GetValue<string>(), out var date)
                ? new WeatherDay(
                    date,
                    day["condition"]?.GetValue<string>(),
                    Number(day["temperature"]),
                    Number(day["templow"]),
                    Number(day["precipitation_probability"]) is { } chance ? (int)Math.Round(chance) : null)
                : null)
            .OfType<WeatherDay>()
            .Take(5)
            .ToList();

        return new WeatherSummary(
            state["entity_id"]?.GetValue<string>() ?? "",
            state["state"]?.GetValue<string>() ?? "unknown",
            Number(attributes["temperature"]),
            attributes["temperature_unit"]?.GetValue<string>(),
            Number(attributes["apparent_temperature"]),
            Number(attributes["humidity"]) is { } humidity ? (int)Math.Round(humidity) : null,
            Number(attributes["wind_speed"]),
            attributes["wind_speed_unit"]?.GetValue<string>(),
            days);
    }

    // HA sends numbers as numbers, but some integrations send them as strings.
    private static double? Number(JsonNode? node) => node?.GetValueKind() switch
    {
        JsonValueKind.Number => node.GetValue<double>(),
        JsonValueKind.String when double.TryParse(node.GetValue<string>(), System.Globalization.CultureInfo.InvariantCulture, out var value) => value,
        _ => null,
    };

    private HttpRequestMessage Authorized(HttpMethod method, string path)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.Token);
        return request;
    }

    private static void ThrowIfUnauthorized(HttpResponseMessage response)
    {
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            throw new SourceException(
                "Home Assistant rejected the token (401). Create a new long-lived access token and update HomeAssistant__Token.");
        }
    }
}
