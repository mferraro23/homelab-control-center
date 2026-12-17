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
    // scene and script fill the dashboard's Automations popup ("Good night", "Movie time"):
    // a scene sets lights to saved states, a script runs steps (turn off, pause music...).
    public string[] Domains { get; set; } = ["light", "switch", "fan", "input_boolean", "media_player", "scene", "script"];

    // The weather entity the board's left column shows (see WeatherConnector). Empty:
    // the first weather.* entity HA has, usually "weather.forecast_home" (Met.no,
    // which HA sets up for the home location during onboarding).
    public string? WeatherEntity { get; set; }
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
    string? Model = null, // "HS103", "Google Nest Hub"
    LightState? Light = null, // lights only: what it can do and how it's set now
    MediaState? Media = null); // media players only: what's playing

// What a media player is playing, for the Music page's now-playing bar.
public record MediaState(
    string? Title,
    string? Artist,
    string? Album,
    string? ArtworkKey, // changes with the artwork; the browser loads /api/home/entities/<id>/artwork?v=<key>
    int? Volume, // 0 to 100
    bool Muted,
    double? DurationSeconds,
    double? PositionSeconds, // where it was at PositionUpdatedAt; the UI moves it along while playing
    DateTimeOffset? PositionUpdatedAt);

// A media command from the Music page.
public record MediaCommand(string Action, int? Volume);

// What a light can do, and its current setting. HA reports capabilities as "color
// modes": "rgb"/"hs"/"xy" (any color), "color_temp" (shades of white),
// "brightness" (dimmable only), "onoff" (neither).
public record LightState(
    bool CanDim,
    bool CanColor,
    bool CanWhite,
    int? Brightness, // percent, 1 to 100; null when off
    int[]? Rgb, // current color, [r, g, b]
    int? ColorTempKelvin, // current white, when in white mode
    int MinKelvin,
    int MaxKelvin,
    string? Effect, // current effect/scene; null or "none" when none
    IReadOnlyList<string> Effects);

// One change to a light, from the dashboard. Any combination; whatever is set is sent.
// Color, white and effect are alternatives: at most one of them per request.
public record LightCommand(int? BrightnessPct, int[]? Rgb, int? ColorTempKelvin, string? Effect);

public record HomeSummary(IReadOnlyList<HomeEntity> Entities, SunInfo? Sun = null, MusicAssistantInfo? MusicAssistant = null);

// The Music Assistant add-on, for the Music page's status line and its settings. From
// the add-on's update entity in HA (update.music_assistant_update): its version, whether
// a newer one is out or being installed, and the add-on's "auto update" setting. Speaker
// counts come from the media players the music_assistant integration made: when none of
// them is reachable, Music Assistant itself is down (or restarting).
public record MusicAssistantInfo(
    string AddonSlug, // "d5369777_music_assistant": who to restart; never taken from a browser
    string? Version,
    string? LatestVersion,
    bool Updating,
    bool AutoUpdate,
    int Players,
    int PlayersAvailable);

// Settings → Music: "Update Music Assistant by itself".
public record AutoUpdateCommand(bool Enabled);

// "Lights follow the sun": the sun's next rise and set (HA's sun.sun entity) and the
// Home Assistant automations that make up the schedule. Those are found by name:
// every automation whose ID starts with "automation.sun_" (docs/sun-lights-guide.md).
// The dashboard turns them on and off together; HA runs them.
public record SunInfo(
    bool AboveHorizon,
    DateTimeOffset? NextSetting,
    DateTimeOffset? NextRising,
    IReadOnlyList<SunAutomation> Automations);

public record SunAutomation(
    string EntityId,
    string Name, // without the "Sun: " that keeps them together in HA's list
    bool Enabled,
    DateTimeOffset? LastTriggered);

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

    // Album art paths on Home Assistant, by entity. Kept here, never sent to browsers:
    // HA's entity_picture URLs carry an access token. Browsers get the art through
    // /api/home/entities/<id>/artwork instead, which looks the path up here.
    private Dictionary<string, string> _artwork = [];
    private DateTimeOffset _metadataFetchedAt = DateTimeOffset.MinValue;
    private bool _metadataWarned;

    public string Key => "home";
    public string DisplayName => "Home Assistant";
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(options.Value.BaseUrl) && !string.IsNullOrWhiteSpace(options.Value.Token);

    // Domains the dashboard may toggle. Media players get play/pause instead:
    // "toggle" on a speaker means power, which isn't what anyone wants from a tap.
    public static readonly string[] ToggleDomains = ["light", "switch", "fan", "input_boolean"];

    // Domains the dashboard may run from the Automations popup.
    public static readonly string[] SceneDomains = ["scene", "script"];

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = Authorized(HttpMethod.Get, "api/states");

        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();

        var states = await response.Content.ReadFromJsonAsync<JsonArray>(ct) ?? throw new JsonException("Empty response");
        _artwork = ArtworkPaths(states);
        var summary = Parse(states, options.Value.Domains, await GetMetadataAsync(http, ct));
        return WithAutoUpdateOverride(summary, DateTimeOffset.UtcNow);
    }

    // HA re-reads add-on settings only every few minutes, so right after "auto update"
    // is changed its update entity still shows the old value. Until it catches up (or
    // 10 minutes pass), the snapshot shows what was set, so the switch doesn't flip back.
    private (bool Enabled, DateTimeOffset Until)? _autoUpdateSet;

    public void RememberAutoUpdate(bool enabled) => _autoUpdateSet = (enabled, DateTimeOffset.UtcNow.AddMinutes(10));

    public HomeSummary WithAutoUpdateOverride(HomeSummary summary, DateTimeOffset now)
    {
        if (_autoUpdateSet is not { } set || summary.MusicAssistant is not { } ma) return summary;
        if (now > set.Until || ma.AutoUpdate == set.Enabled)
        {
            _autoUpdateSet = null; // HA caught up, or gave up waiting
            return summary;
        }
        return summary with { MusicAssistant = ma with { AutoUpdate = set.Enabled } };
    }

    // Turns a light, switch, fan or toggle helper on if it's off and off if it's on,
    // using Home Assistant's own <domain>.toggle service.
    public Task<bool> ToggleAsync(string entityId, CancellationToken ct) =>
        CanToggle(entityId) ? CallServiceAsync(entityId.Split('.')[0], "toggle", entityId, ct) : Task.FromResult(false);

    // Play if paused, pause if playing (media_player.media_play_pause).
    public Task<bool> PlayPauseAsync(string entityId, CancellationToken ct) =>
        CanPlayPause(entityId) ? CallServiceAsync("media_player", "media_play_pause", entityId, ct) : Task.FromResult(false);

    // Runs a scene or a script (scene.turn_on / script.turn_on). Both are "fire and
    // forget": a scene has no off, and a script finishes by itself.
    public Task<bool> ActivateAsync(string entityId, CancellationToken ct) =>
        CanActivate(entityId) ? CallServiceAsync(entityId.Split('.')[0], "turn_on", entityId, ct) : Task.FromResult(false);

    // Sets brightness, color, white or effect (light.turn_on, which also turns it on).
    // Check the command with ValidateLight first.
    public Task<bool> SetLightAsync(string entityId, LightCommand command, CancellationToken ct)
    {
        if (!IsValidId(entityId, ["light"])) return Task.FromResult(false);
        var data = new Dictionary<string, object>();
        if (command.BrightnessPct is { } pct) data["brightness_pct"] = pct;
        if (command.Rgb is { } rgb) data["rgb_color"] = rgb; // HA converts for lights that work in hs or xy
        if (command.ColorTempKelvin is { } kelvin) data["color_temp_kelvin"] = kelvin;
        if (command.Effect is { } effect) data["effect"] = effect;
        return CallServiceAsync("light", "turn_on", entityId, ct, data);
    }

    // Why a light command can't be sent, or null if it's fine. Checked against what the
    // light says it supports (from the latest snapshot), so nothing odd reaches HA.
    public static string? ValidateLight(LightCommand command, LightState? light)
    {
        if (light is null) return "That isn't a light Home Assistant knows about.";
        var modes = new object?[] { command.Rgb, command.ColorTempKelvin, command.Effect }.Count(x => x is not null);
        if (modes == 0 && command.BrightnessPct is null) return "Nothing to change.";
        if (modes > 1) return "Send a color, a white or an effect, not more than one.";
        if (command.BrightnessPct is { } pct && (pct is < 1 or > 100 || !light.CanDim))
            return light.CanDim ? "Brightness must be 1 to 100%." : "This light can't be dimmed.";
        if (command.Rgb is { } rgb && (rgb.Length != 3 || rgb.Any(c => c is < 0 or > 255) || !light.CanColor))
            return light.CanColor ? "A color is three numbers from 0 to 255." : "This light can't change color.";
        if (command.ColorTempKelvin is { } k && (!light.CanWhite || k < light.MinKelvin || k > light.MaxKelvin))
            return light.CanWhite ? $"White must be {light.MinKelvin} to {light.MaxKelvin} K." : "This light has no white setting.";
        if (command.Effect is { } effect && !light.Effects.Contains(effect))
            return "This light doesn't have that effect.";
        return null;
    }

    private async Task<bool> CallServiceAsync(
        string domain, string service, string entityId, CancellationToken ct, Dictionary<string, object>? data = null)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = Authorized(HttpMethod.Post, $"api/services/{domain}/{service}");
        var body = new Dictionary<string, object>(data ?? []) { ["entity_id"] = entityId };
        request.Content = JsonContent.Create(body);

        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();
        return true;
    }

    public bool CanToggle(string entityId) => IsValidId(entityId, ToggleDomains);

    public bool CanPlayPause(string entityId) => IsValidId(entityId, ["media_player"]);

    public bool CanActivate(string entityId) => IsValidId(entityId, SceneDomains);

    public static readonly string[] MediaActions = ["play_pause", "next", "previous", "volume"];

    // Why a media command can't be sent, or null if it's fine.
    public static string? ValidateMedia(MediaCommand command) => command switch
    {
        { Action: var a } when !MediaActions.Contains(a) => $"Unknown action. Use one of: {string.Join(", ", MediaActions)}.",
        { Action: "volume", Volume: null or < 0 or > 100 } => "Volume must be 0 to 100.",
        _ => null,
    };

    // Play/pause, next, previous or volume on a media player.
    public Task<bool> MediaAsync(string entityId, MediaCommand command, CancellationToken ct)
    {
        if (!CanPlayPause(entityId) || ValidateMedia(command) is not null) return Task.FromResult(false);
        return command.Action switch
        {
            "next" => CallServiceAsync("media_player", "media_next_track", entityId, ct),
            "previous" => CallServiceAsync("media_player", "media_previous_track", entityId, ct),
            "volume" => CallServiceAsync("media_player", "volume_set", entityId, ct,
                new Dictionary<string, object> { ["volume_level"] = Math.Round(command.Volume!.Value / 100.0, 2) }),
            _ => CallServiceAsync("media_player", "media_play_pause", entityId, ct),
        };
    }

    // The album art for a player, fetched from Home Assistant with our token.
    // Null when there's none (or the player isn't one we know).
    public async Task<(byte[] Bytes, string ContentType)?> GetArtworkAsync(string entityId, CancellationToken ct)
    {
        if (!CanPlayPause(entityId) || !_artwork.TryGetValue(entityId, out var path)) return null;
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = Authorized(HttpMethod.Get, path.TrimStart('/'));
        using var response = await http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) return null;
        var type = response.Content.Headers.ContentType?.MediaType ?? "image/jpeg";
        if (!type.StartsWith("image/", StringComparison.Ordinal)) return null; // only ever pass images through
        return (await response.Content.ReadAsByteArrayAsync(ct), type);
    }

    // Only HA-relative paths ("/api/media_player_proxy/..."): an absolute URL would make
    // our API fetch from anywhere a player's metadata points.
    private static Dictionary<string, string> ArtworkPaths(JsonArray states) =>
        states.OfType<JsonObject>()
            .Select(s => (Id: s["entity_id"]?.GetValue<string>() ?? "", Path: Text(s["attributes"]?["entity_picture"])))
            .Where(x => x.Id.StartsWith("media_player.", StringComparison.Ordinal) && x.Path is not null
                        && x.Path.StartsWith('/') && !x.Path.StartsWith("//", StringComparison.Ordinal))
            .ToDictionary(x => x.Id, x => x.Path!);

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
        {%- for s in states if s.domain in ['light', 'switch', 'fan', 'input_boolean', 'media_player', 'scene', 'script'] and not is_hidden_entity(s.entity_id) -%}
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
        return new HomeSummary(entities, ParseSun(states), ParseMusicAssistant(states, entities));
    }

    // ---------- The Music Assistant add-on ----------

    // An add-on's update entity has the add-on's icon as its picture, and that path holds
    // its slug: "/api/hassio/addons/d5369777_music_assistant/icon". The slug is the
    // repository's ID, "_", then "music_assistant" (just "music_assistant" if built in).
    private static readonly System.Text.RegularExpressions.Regex AddonIcon =
        new(@"^/api/hassio/addons/((?:[a-z0-9]+_)?music_assistant)/icon$");

    // Null when HA has no Music Assistant add-on (e.g. it runs elsewhere, in Docker).
    public static MusicAssistantInfo? ParseMusicAssistant(JsonArray states, IReadOnlyList<HomeEntity> entities)
    {
        var update = states.OfType<JsonObject>()
            .Where(s => s["entity_id"]?.GetValue<string>()?.StartsWith("update.", StringComparison.Ordinal) == true)
            .Select(s => (State: s, Match: AddonIcon.Match(Text(s["attributes"]?["entity_picture"]) ?? "")))
            .FirstOrDefault(x => x.Match.Success);
        if (update.State is null) return null;

        var a = update.State["attributes"] as JsonObject;
        bool Flag(string key) => a?[key] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
        var players = entities.Where(e => e.Domain == "media_player" && e.Integration == "music_assistant").ToList();
        return new MusicAssistantInfo(
            AddonSlug: update.Match.Groups[1].Value,
            Version: Text(a?["installed_version"]),
            LatestVersion: Text(a?["latest_version"]),
            Updating: Flag("in_progress"),
            AutoUpdate: Flag("auto_update"),
            Players: players.Count,
            PlayersAvailable: players.Count(p => p.State is not ("unavailable" or "unknown")));
    }

    public static bool IsAddonSlug(string slug) => AddonIcon.IsMatch($"/api/hassio/addons/{slug}/icon");

    // Restarts the add-on (hassio.addon_restart). Music Assistant is gone for about a
    // minute; its speakers come back in HA by themselves.
    public async Task RestartAddonAsync(string slug, CancellationToken ct)
    {
        if (!IsAddonSlug(slug)) throw new ArgumentException("Not a Music Assistant add-on", nameof(slug));
        var http = httpFactory.CreateClient(HttpClientName);
        using var request = Authorized(HttpMethod.Post, "api/services/hassio/addon_restart");
        request.Content = JsonContent.Create(new { addon = slug });
        using var response = await http.SendAsync(request, ct);
        ThrowIfUnauthorized(response);
        response.EnsureSuccessStatusCode();
    }

    public const string SunAutomationPrefix = "automation.sun_";

    // Null when there's neither a sun.sun nor any sun automation. Without sun.sun (HA's
    // "Sun" integration isn't added) the automations still show, just without times.
    public static SunInfo? ParseSun(JsonArray states)
    {
        var all = states.OfType<JsonObject>().ToList();
        var sun = all.FirstOrDefault(s => s["entity_id"]?.GetValue<string>() == "sun.sun");

        var automations = all
            .Where(s => s["entity_id"]?.GetValue<string>() is { } id && IsSunAutomation(id))
            .Select(s => new SunAutomation(
                s["entity_id"]!.GetValue<string>(),
                SunName(s["attributes"]?["friendly_name"]?.GetValue<string>() ?? s["entity_id"]!.GetValue<string>()),
                s["state"]?.GetValue<string>() == "on",
                Time(s["attributes"]?["last_triggered"])))
            .OrderBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (sun is null && automations.Count == 0) return null;

        return new SunInfo(
            sun?["state"]?.GetValue<string>() == "above_horizon",
            Time(sun?["attributes"]?["next_setting"]),
            Time(sun?["attributes"]?["next_rising"]),
            automations);
    }

    public static bool IsSunAutomation(string entityId) =>
        entityId.StartsWith(SunAutomationPrefix, StringComparison.Ordinal)
        && entityId.Length > SunAutomationPrefix.Length
        && entityId[SunAutomationPrefix.Length..].All(c => char.IsAsciiLetterLower(c) || char.IsAsciiDigit(c) || c == '_');

    // "Sun: Living room lamps on at sunset" -> "Living room lamps on at sunset".
    private static string SunName(string name)
    {
        name = name.Trim();
        return name.StartsWith("Sun:", StringComparison.OrdinalIgnoreCase) ? name[4..].Trim() : name;
    }

    private static DateTimeOffset? Time(JsonNode? node) =>
        node?.GetValueKind() == JsonValueKind.String && DateTimeOffset.TryParse(node.GetValue<string>(), out var time) ? time : null;

    // Turns every sun automation on or off (automation.turn_on / turn_off). HA keeps
    // the setting, so it survives restarts of the dashboard and of HA.
    public async Task SetSunLightsAsync(bool enabled, IEnumerable<string> automationIds, CancellationToken ct)
    {
        foreach (var id in automationIds.Where(IsSunAutomation))
        {
            await CallServiceAsync("automation", enabled ? "turn_on" : "turn_off", id, ct);
        }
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
            Model: meta?.Model,
            Light: domain == "light" ? ToLight(state["state"]?.GetValue<string>(), attributes) : null,
            Media: domain == "media_player" ? ToMedia(attributes) : null);
    }

    public static MediaState ToMedia(JsonObject? a)
    {
        double? Number(string key) => a?[key] is JsonValue v && v.TryGetValue<double>(out var d) ? d : null;
        var picture = Text(a?["entity_picture"]);
        return new MediaState(
            Title: Text(a?["media_title"]),
            Artist: Text(a?["media_artist"]),
            Album: Text(a?["media_album_name"]),
            // A short fingerprint of the picture path: new track, new key, so the browser
            // fetches the new art instead of showing a cached one. The path itself stays here.
            ArtworkKey: picture is null ? null
                : Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(picture)))[..12],
            Volume: Number("volume_level") is { } level ? (int)Math.Round(level * 100) : null,
            Muted: a?["is_volume_muted"] is JsonValue m && m.TryGetValue<bool>(out var muted) && muted,
            DurationSeconds: Number("media_duration"),
            PositionSeconds: Number("media_position"),
            PositionUpdatedAt: DateTimeOffset.TryParse(Text(a?["media_position_updated_at"]), out var at) ? at : null);
    }

    private static readonly string[] ColorModes = ["hs", "rgb", "rgbw", "rgbww", "xy"];

    public static LightState ToLight(string? state, JsonObject? a)
    {
        var modes = (a?["supported_color_modes"] as JsonArray)?.Select(Text).OfType<string>().ToList() ?? [];
        var on = state == "on";
        var rgb = (a?["rgb_color"] as JsonArray)?.Select(n => n is JsonValue v ? (int)Math.Round(v.GetValue<double>()) : 0).ToArray();
        return new LightState(
            CanDim: modes.Any(m => m != "onoff"),
            CanColor: modes.Any(ColorModes.Contains),
            CanWhite: modes.Contains("color_temp"),
            Brightness: on && a?["brightness"] is JsonValue b ? Math.Max(1, (int)Math.Round(b.GetValue<double>() / 255 * 100)) : null,
            Rgb: on && rgb is { Length: 3 } ? rgb : null,
            ColorTempKelvin: on && Text(a?["color_mode"]) == "color_temp" && a?["color_temp_kelvin"] is JsonValue k
                ? (int)Math.Round(k.GetValue<double>()) : null,
            MinKelvin: a?["min_color_temp_kelvin"] is JsonValue min ? (int)min.GetValue<double>() : 2000,
            MaxKelvin: a?["max_color_temp_kelvin"] is JsonValue max ? (int)max.GetValue<double>() : 6500,
            Effect: on ? Text(a?["effect"]) : null,
            Effects: (a?["effect_list"] as JsonArray)?.Select(Text).OfType<string>()
                .Where(e => !e.Equals("none", StringComparison.OrdinalIgnoreCase)).ToList() ?? []);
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
