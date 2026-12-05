using System.Net;
using System.Text.Json.Nodes;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace api.Tests;

public class WeatherConnectorTests
{
    private readonly FakeTimeProvider time = new(new DateTimeOffset(2026, 12, 5, 18, 0, 0, TimeSpan.Zero));

    // Trimmed from HA: GET /api/states/weather.forecast_home (Met.no).
    private const string State = """
        {
          "entity_id": "weather.forecast_home",
          "state": "partlycloudy",
          "attributes": {
            "temperature": 41.2, "apparent_temperature": 36.0, "temperature_unit": "°F",
            "humidity": 63, "wind_speed": 9.3, "wind_speed_unit": "mph",
            "friendly_name": "Forecast Home"
          }
        }
        """;

    // POST /api/services/weather/get_forecasts?return_response
    private const string Forecast = """
        {
          "changed_states": [],
          "service_response": {
            "weather.forecast_home": {
              "forecast": [
                { "datetime": "2026-12-05T17:00:00+00:00", "condition": "partlycloudy", "temperature": 44.1, "templow": 30.2, "precipitation_probability": 10 },
                { "datetime": "2026-12-06T17:00:00+00:00", "condition": "rainy", "temperature": "40", "templow": 33 }
              ]
            }
          }
        }
        """;

    private const string States = """
        [
          { "entity_id": "light.lamp", "state": "on", "attributes": {} },
          { "entity_id": "weather.backyard", "state": "sunny", "attributes": {} },
          { "entity_id": "weather.forecast_home", "state": "sunny", "attributes": {} }
        ]
        """;

    private WeatherConnector Connector(FakeHttp http, string? entity = null) => new(
        http.Factory("http://ha.test/"),
        Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test", Token = "t", WeatherEntity = entity }),
        time);

    private static FakeHttp Ha() => new(request => request.RequestUri!.AbsolutePath switch
    {
        "/api/states" => FakeHttp.Json(States),
        "/api/states/weather.forecast_home" => FakeHttp.Json(State),
        "/api/services/weather/get_forecasts" => FakeHttp.Json(Forecast),
        _ => FakeHttp.Status(HttpStatusCode.NotFound),
    });

    [Fact]
    public void Parse_ReadsNowAndTheDailyForecast()
    {
        var forecast = JsonNode.Parse(Forecast)!["service_response"]!["weather.forecast_home"]!["forecast"]!.AsArray();
        var weather = WeatherConnector.Parse(JsonNode.Parse(State)!.AsObject(), forecast);

        Assert.Equal("partlycloudy", weather.Condition);
        Assert.Equal(41.2, weather.Temperature);
        Assert.Equal("°F", weather.TemperatureUnit);
        Assert.Equal(36.0, weather.ApparentTemperature);
        Assert.Equal(63, weather.Humidity);
        Assert.Equal(2, weather.Days.Count);
        Assert.Equal(44.1, weather.Days[0].High);
        Assert.Equal(30.2, weather.Days[0].Low);
        Assert.Equal(10, weather.Days[0].PrecipitationChance);
        Assert.Equal(40, weather.Days[1].High); // sent as a string by some integrations
        Assert.Null(weather.Days[1].PrecipitationChance);
    }

    [Fact]
    public async Task Fetch_FindsForecastHome_AndAsksForADailyForecast()
    {
        var http = Ha();
        var weather = (WeatherSummary)await Connector(http).FetchAsync(CancellationToken.None);

        Assert.Equal("weather.forecast_home", weather.EntityId); // preferred over weather.backyard
        var forecastCall = http.Requests.Single(r => r.Path == "/api/services/weather/get_forecasts");
        Assert.Equal("?return_response", forecastCall.Request.RequestUri!.Query);
        Assert.Contains("\"type\":\"daily\"", forecastCall.Body);
        Assert.Equal("Bearer", forecastCall.Request.Headers.Authorization!.Scheme);
    }

    [Fact]
    public async Task Fetch_ReusesTheLastAnswerForTenMinutes()
    {
        var http = Ha();
        var connector = Connector(http, "weather.forecast_home");

        await connector.FetchAsync(CancellationToken.None);
        time.Advance(TimeSpan.FromMinutes(9));
        await connector.FetchAsync(CancellationToken.None);
        Assert.Single(http.Requests, r => r.Path == "/api/states/weather.forecast_home");

        time.Advance(TimeSpan.FromMinutes(2));
        await connector.FetchAsync(CancellationToken.None);
        Assert.Equal(2, http.Requests.Count(r => r.Path == "/api/states/weather.forecast_home"));
    }

    [Fact]
    public async Task Fetch_WithoutAForecast_StillShowsNow()
    {
        var http = new FakeHttp(request => request.RequestUri!.AbsolutePath == "/api/states/weather.forecast_home"
            ? FakeHttp.Json(State)
            : FakeHttp.Status(HttpStatusCode.BadRequest)); // HA too old for return_response
        var weather = (WeatherSummary)await Connector(http, "weather.forecast_home").FetchAsync(CancellationToken.None);

        Assert.Equal(41.2, weather.Temperature);
        Assert.Empty(weather.Days);
    }

    [Fact]
    public async Task Fetch_NoWeatherEntity_SaysHowToAddOne()
    {
        var http = new FakeHttp(_ => FakeHttp.Json("""[ { "entity_id": "light.lamp", "state": "on" } ]"""));
        var ex = await Assert.ThrowsAsync<SourceException>(() => Connector(http).FetchAsync(CancellationToken.None));
        Assert.Contains("Met.no", ex.Message);
    }
}
