using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Connectors;

public class HomeAssistantOptions
{
    public const string Section = "HomeAssistant";

    // e.g. http://192.168.50.112 (or :8123; confirm `server_port`). After the HTTPS
    // add-on: https://ha.lan, plus CaCertificatePath below.
    public string? BaseUrl { get; set; }

    // A long-lived access token (your HA profile > Security > Long-lived access tokens).
    public string? Token { get; set; }

    // Optional: a PEM file with the home root CA certificate (public part only).
    // When set, HTTPS to Home Assistant is trusted if it chains to this root, so the
    // pod doesn't need the CA in its system trust store. See docs/phase-4-guide.md.
    public string? CaCertificatePath { get; set; }

    // Which entity domains to show. Everything else (sensors, automations...) is left out.
    public string[] Domains { get; set; } = ["light", "switch", "fan", "media_player"];
}

public record HomeEntity(
    string EntityId,
    string Domain,
    string Name,
    string State, // "on", "off", "playing", "unavailable"...
    string? Detail, // what's playing, brightness, etc.
    DateTimeOffset? LastChanged);

public record HomeSummary(IReadOnlyList<HomeEntity> Entities);

// Home Assistant's REST API, read-only for now: GET /api/states returns every
// entity's current state. The token goes in an "Authorization: Bearer" header.
//
// Commands (turning a light on) come later, and only after the dashboard itself
// requires a login: see "Commands need authentication first" in docs/PLAN.md.
public class HomeAssistantConnector(IHttpClientFactory httpFactory, IOptions<HomeAssistantOptions> options) : IDataSource
{
    public const string HttpClientName = "homeassistant";

    public string Key => "home";
    public string DisplayName => "Home Assistant";
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(options.Value.BaseUrl) && !string.IsNullOrWhiteSpace(options.Value.Token);

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Get, "api/states");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.Token);

        using var response = await http.SendAsync(request, ct);
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            throw new SourceException(
                "Home Assistant rejected the token (401). Create a new long-lived access token and update HomeAssistant__Token.");
        }
        response.EnsureSuccessStatusCode();

        var states = await response.Content.ReadFromJsonAsync<JsonArray>(ct) ?? throw new JsonException("Empty response");
        return Parse(states, options.Value.Domains);
    }

    public static HomeSummary Parse(JsonArray states, IReadOnlyCollection<string> domains)
    {
        var entities = states
            .OfType<JsonObject>()
            .Select(ToEntity)
            .Where(entity => domains.Contains(entity.Domain))
            .OrderBy(entity => entity.Domain, StringComparer.Ordinal)
            .ThenBy(entity => entity.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return new HomeSummary(entities);
    }

    private static HomeEntity ToEntity(JsonObject state)
    {
        var entityId = state["entity_id"]?.GetValue<string>() ?? "";
        var domain = entityId.Split('.')[0];
        var attributes = state["attributes"] as JsonObject;
        return new HomeEntity(
            EntityId: entityId,
            Domain: domain,
            Name: attributes?["friendly_name"]?.GetValue<string>() ?? entityId,
            State: state["state"]?.GetValue<string>() ?? "unknown",
            Detail: Detail(domain, attributes),
            LastChanged: DateTimeOffset.TryParse(state["last_changed"]?.GetValue<string>(), out var changed) ? changed : null);
    }

    private static string? Detail(string domain, JsonObject? attributes)
    {
        if (attributes is null) return null;
        switch (domain)
        {
            case "media_player":
                // Music Assistant players are media_player entities too.
                var title = attributes["media_title"]?.GetValue<string>();
                var artist = attributes["media_artist"]?.GetValue<string>();
                return (title, artist) switch
                {
                    (null, _) => null,
                    (_, null) => title,
                    _ => $"{title} · {artist}",
                };
            case "light" when attributes["brightness"] is JsonValue brightness:
                // 0 to 255 in Home Assistant; people think in percent.
                return $"{Math.Round(brightness.GetValue<double>() / 255 * 100)}%";
            default:
                return null;
        }
    }
}
