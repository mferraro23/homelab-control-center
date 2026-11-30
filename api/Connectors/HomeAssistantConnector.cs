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
    // input_boolean is a Home Assistant "Toggle" helper: an on/off switch that exists
    // only in HA (Settings → Devices & services → Helpers), handy for "Guest mode".
    public string[] Domains { get; set; } = ["light", "switch", "fan", "input_boolean", "media_player"];
}

public record HomeEntity(
    string EntityId,
    string Domain,
    string Name,
    string State, // "on", "off", "playing", "unavailable"...
    string? Detail, // what's playing, brightness, etc.
    DateTimeOffset? LastChanged);

public record HomeSummary(IReadOnlyList<HomeEntity> Entities);

// Home Assistant's REST API. Reading: GET /api/states returns every entity's current
// state. Commands: POST /api/services/<domain>/<service> (e.g. light/toggle). The
// token goes in an "Authorization: Bearer" header either way.
//
// Commands are only reachable through endpoints that require a dashboard sign-in
// (api/Auth/ControlsAuth.cs): see "Commands need authentication first" in docs/PLAN.md.
public class HomeAssistantConnector(IHttpClientFactory httpFactory, IOptions<HomeAssistantOptions> options) : IDataSource
{
    public const string HttpClientName = "homeassistant";

    public string Key => "home";
    public string DisplayName => "Home Assistant";
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(options.Value.BaseUrl) && !string.IsNullOrWhiteSpace(options.Value.Token);

    // Domains the dashboard may toggle. Media players are shown but not toggled:
    // "toggle" on a speaker means power, which isn't what anyone wants from a tap.
    public static readonly string[] ToggleDomains = ["light", "switch", "fan", "input_boolean"];

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Get, "api/states");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.Token);

        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();

        var states = await response.Content.ReadFromJsonAsync<JsonArray>(ct) ?? throw new JsonException("Empty response");
        return Parse(states, options.Value.Domains);
    }

    // Turns a light, switch or fan on if it's off and off if it's on, using Home
    // Assistant's own <domain>.toggle service. Returns false if the entity can't be
    // toggled from here (wrong domain or a malformed ID), without calling HA.
    public async Task<bool> ToggleAsync(string entityId, CancellationToken ct)
    {
        if (!CanToggle(entityId)) return false;
        var domain = entityId.Split('.')[0];

        var http = httpFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Post, $"api/services/{domain}/toggle")
        {
            Content = JsonContent.Create(new Dictionary<string, string> { ["entity_id"] = entityId }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.Token);

        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();
        return true;
    }

    // "light.kitchen_ceiling": a domain we allow, a dot, then lowercase letters, digits
    // and underscores, which is all Home Assistant allows in an entity ID. Checking it
    // here means nothing else can be smuggled into the service URL.
    public bool CanToggle(string entityId)
    {
        var parts = entityId.Split('.');
        return parts.Length == 2
            && ToggleDomains.Contains(parts[0])
            && options.Value.Domains.Contains(parts[0])
            && parts[1].Length > 0
            && parts[1].All(c => c is (>= 'a' and <= 'z') or (>= '0' and <= '9') or '_');
    }

    private static void ThrowIfUnauthorized(HttpResponseMessage response)
    {
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            throw new SourceException(
                "Home Assistant rejected the token (401). Create a new long-lived access token and update HomeAssistant__Token.");
        }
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
