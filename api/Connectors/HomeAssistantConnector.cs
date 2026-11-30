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
    DateTimeOffset? LastChanged,
    // Where it is and what it belongs to, from HA's registries (see Metadata below).
    // All null if HA wouldn't say (e.g. a non-admin token): the UI then puts it in "Other".
    string? Area = null, // the room set in HA ("Bedroom")
    string? DeviceId = null, // entities of one device (a plug and its LED) share this
    string? DeviceName = null,
    string? Integration = null, // "tplink", "govee_light_local", "music_assistant", "cast"...
    string? Model = null); // "HS103", "Google Nest Hub"

public record HomeSummary(IReadOnlyList<HomeEntity> Entities);

// Home Assistant's REST API. Reading: GET /api/states returns every entity's current
// state. Commands: POST /api/services/<domain>/<service> (e.g. light/toggle). The
// token goes in an "Authorization: Bearer" header either way.
//
// Rooms, devices and integrations aren't in /api/states. They live in HA's registries,
// which the REST API doesn't expose, so we ask HA to render a template that looks
// them up (POST /api/template). That changes rarely, so it's cached for a minute.
//
// Commands are only reachable through endpoints that require a dashboard sign-in
// (api/Auth/ControlsAuth.cs): see "Commands need authentication first" in docs/PLAN.md.
public class HomeAssistantConnector(
    IHttpClientFactory httpFactory,
    IOptions<HomeAssistantOptions> options,
    ILogger<HomeAssistantConnector>? logger = null) : IDataSource
{
    public const string HttpClientName = "homeassistant";
    private static readonly TimeSpan MetadataMaxAge = TimeSpan.FromMinutes(1);

    private Dictionary<string, EntityMetadata> _metadata = [];
    private DateTimeOffset _metadataFetchedAt = DateTimeOffset.MinValue;
    private bool _metadataWarned;

    public string Key => "home";
    public string DisplayName => "Home Assistant";
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(options.Value.BaseUrl) && !string.IsNullOrWhiteSpace(options.Value.Token);

    // Domains the dashboard may toggle. Media players get play/pause instead:
    // "toggle" on a speaker means power, which isn't what anyone wants from a tap.
    public static readonly string[] ToggleDomains = ["light", "switch", "fan", "input_boolean"];

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = Authorized(HttpMethod.Get, "api/states");

        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();

        var states = await response.Content.ReadFromJsonAsync<JsonArray>(ct) ?? throw new JsonException("Empty response");
        return Parse(states, options.Value.Domains, await GetMetadataAsync(http, ct));
    }

    // Turns a light, switch, fan or toggle helper on if it's off and off if it's on,
    // using Home Assistant's own <domain>.toggle service.
    public Task<bool> ToggleAsync(string entityId, CancellationToken ct) =>
        CanToggle(entityId) ? CallServiceAsync(entityId.Split('.')[0], "toggle", entityId, ct) : Task.FromResult(false);

    // Play if paused, pause if playing (media_player.media_play_pause).
    public Task<bool> PlayPauseAsync(string entityId, CancellationToken ct) =>
        CanPlayPause(entityId) ? CallServiceAsync("media_player", "media_play_pause", entityId, ct) : Task.FromResult(false);

    private async Task<bool> CallServiceAsync(string domain, string service, string entityId, CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = Authorized(HttpMethod.Post, $"api/services/{domain}/{service}");
        request.Content = JsonContent.Create(new Dictionary<string, string> { ["entity_id"] = entityId });

        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();
        return true;
    }

    public bool CanToggle(string entityId) => IsValidId(entityId, ToggleDomains);

    public bool CanPlayPause(string entityId) => IsValidId(entityId, ["media_player"]);

    // "light.kitchen_ceiling": a domain we allow, a dot, then lowercase letters, digits
    // and underscores, which is all Home Assistant allows in an entity ID. Checking it
    // here means nothing else can be smuggled into the service URL.
    private bool IsValidId(string entityId, IReadOnlyCollection<string> allowedDomains)
    {
        var parts = entityId.Split('.');
        return parts.Length == 2
            && allowedDomains.Contains(parts[0])
            && options.Value.Domains.Contains(parts[0])
            && parts[1].Length > 0
            && parts[1].All(c => c is (>= 'a' and <= 'z') or (>= '0' and <= '9') or '_');
    }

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

    // ---------- Rooms, devices and integrations (HA's registries) ----------

    public record EntityMetadata(string? Area, string? DeviceId, string? DeviceName, string? Integration, string? Model);

    // Runs inside Home Assistant. For each entity we show, looks up its area (the
    // entity's own, else its device's), its device, and the integration that made it.
    // Hidden entities are skipped, so hiding one in HA hides it here too.
    public const string MetadataTemplate = """
        {%- set ns = namespace(rows=[]) -%}
        {%- for s in states if s.domain in ['light', 'switch', 'fan', 'input_boolean', 'media_player'] and not is_hidden_entity(s.entity_id) -%}
        {%- set dev = device_id(s.entity_id) -%}
        {%- set entry = device_attr(dev, 'primary_config_entry') if dev else none -%}
        {%- set ns.rows = ns.rows + [{
          'entity_id': s.entity_id,
          'area': area_name(s.entity_id),
          'device_id': dev,
          'device_name': (device_attr(dev, 'name_by_user') or device_attr(dev, 'name')) if dev else none,
          'model': device_attr(dev, 'model') if dev else none,
          'integration': config_entry_attr(entry, 'domain') if entry else none
        }] -%}
        {%- endfor -%}
        {{ ns.rows | tojson }}
        """;

    // Rooms are nice to have, not essential: if HA won't render the template (the
    // token's user isn't an admin, or an older HA), keep showing everything in "Other".
    private async Task<IReadOnlyDictionary<string, EntityMetadata>> GetMetadataAsync(HttpClient http, CancellationToken ct)
    {
        if (DateTimeOffset.UtcNow - _metadataFetchedAt < MetadataMaxAge) return _metadata;
        try
        {
            using var request = Authorized(HttpMethod.Post, "api/template");
            request.Content = JsonContent.Create(new { template = MetadataTemplate });
            using var response = await http.SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            _metadata = ParseMetadata(await response.Content.ReadAsStringAsync(ct));
            _metadataWarned = false;
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException)
        {
            if (!_metadataWarned)
            {
                logger?.LogWarning(ex, "Couldn't read rooms and devices from Home Assistant; showing entities without them");
                _metadataWarned = true;
            }
        }
        _metadataFetchedAt = DateTimeOffset.UtcNow; // on failure too, so a broken template isn't retried every 10 s
        return _metadata;
    }

    public static Dictionary<string, EntityMetadata> ParseMetadata(string json)
    {
        var rows = JsonNode.Parse(json)?.AsArray() ?? throw new JsonException("Empty template result");
        return rows.OfType<JsonObject>()
            .Where(row => row["entity_id"] is not null)
            .ToDictionary(
                row => row["entity_id"]!.GetValue<string>(),
                row => new EntityMetadata(
                    Area: Text(row["area"]),
                    DeviceId: Text(row["device_id"]),
                    DeviceName: Text(row["device_name"])?.Trim(),
                    Integration: Text(row["integration"]),
                    Model: Text(row["model"])));
    }

    private static string? Text(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) && !string.IsNullOrWhiteSpace(text) ? text : null;

    // ---------- States ----------

    public static HomeSummary Parse(
        JsonArray states,
        IReadOnlyCollection<string> domains,
        IReadOnlyDictionary<string, EntityMetadata>? metadata = null)
    {
        var entities = states
            .OfType<JsonObject>()
            .Select(state => ToEntity(state, metadata))
            .Where(entity => domains.Contains(entity.Domain))
            // When HA gave us metadata, it already skipped hidden entities: keep that.
            .Where(entity => metadata is null || metadata.Count == 0 || metadata.ContainsKey(entity.EntityId))
            .OrderBy(entity => entity.Domain, StringComparer.Ordinal)
            .ThenBy(entity => entity.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return new HomeSummary(entities);
    }

    private static HomeEntity ToEntity(JsonObject state, IReadOnlyDictionary<string, EntityMetadata>? metadata)
    {
        var entityId = state["entity_id"]?.GetValue<string>() ?? "";
        var domain = entityId.Split('.')[0];
        var attributes = state["attributes"] as JsonObject;
        var meta = metadata?.GetValueOrDefault(entityId);
        return new HomeEntity(
            EntityId: entityId,
            Domain: domain,
            Name: attributes?["friendly_name"]?.GetValue<string>()?.Trim() ?? entityId,
            State: state["state"]?.GetValue<string>() ?? "unknown",
            Detail: Detail(domain, attributes),
            LastChanged: DateTimeOffset.TryParse(state["last_changed"]?.GetValue<string>(), out var changed) ? changed : null,
            Area: meta?.Area,
            DeviceId: meta?.DeviceId,
            DeviceName: meta?.DeviceName,
            Integration: meta?.Integration,
            Model: meta?.Model);
    }

    private static string? Detail(string domain, JsonObject? attributes)
    {
        if (attributes is null) return null;
        switch (domain)
        {
            case "media_player":
                // What's playing, for the Music page.
                var title = Text(attributes["media_title"]);
                var artist = Text(attributes["media_artist"]);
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
