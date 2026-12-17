using api.Auth;
using api.Connectors;
using api.Sources;

namespace api.Commands;

// Endpoints that change things in the house. Every one goes through RequireControls():
// signed in, and sent by the dashboard's own page (see api/Auth/ControlsAuth.cs).
public static class HomeCommands
{
    public static void MapHomeCommands(this WebApplication app)
    {
        // POST /api/home/entities/light.kitchen/toggle
        app.MapPost("/api/home/entities/{entityId}/toggle", (
                string entityId, HomeAssistantConnector home, DashboardPoller poller,
                ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
            RunAsync(entityId, "Toggled", home, poller, logger,
                home.CanToggle,
                "Only lights, switches, fans and toggle helpers can be toggled",
                home.ToggleAsync, ct))
        .RequireControls();

        // POST /api/home/entities/media_player.kitchen_display/play-pause
        app.MapPost("/api/home/entities/{entityId}/play-pause", (
                string entityId, HomeAssistantConnector home, DashboardPoller poller,
                ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
            RunAsync(entityId, "Played/paused", home, poller, logger,
                home.CanPlayPause,
                "Only media players can be played or paused",
                home.PlayPauseAsync, ct))
        .RequireControls();

        // POST /api/home/entities/script.good_night/activate
        // From the Automations popup: runs a Home Assistant scene or script.
        app.MapPost("/api/home/entities/{entityId}/activate", (
                string entityId, HomeAssistantConnector home, DashboardPoller poller,
                ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
            RunAsync(entityId, "Ran", home, poller, logger,
                home.CanActivate,
                "Only scenes and scripts can be run",
                home.ActivateAsync, ct))
        .RequireControls();

        // POST /api/home/entities/light.h6046/light  { "rgb": [255, 120, 0] }
        // Brightness, color, white or effect, checked against what the light supports.
        app.MapPost("/api/home/entities/{entityId}/light", (
                string entityId, LightCommand command, HomeAssistantConnector home, SnapshotStore store,
                DashboardPoller poller, ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
        {
            var light = (store.Get(home.Key)?.Data as HomeSummary)?.Entities
                .FirstOrDefault(e => e.EntityId == entityId)?.Light;
            if (ControlsLightCheck(entityId, command, light) is { } problem) return Task.FromResult(problem);
            return RunAsync(entityId, "Set light", home, poller, logger,
                id => id.StartsWith("light.", StringComparison.Ordinal),
                "Only lights have color and brightness",
                (id, token) => home.SetLightAsync(id, command, token), ct);
        })
        .RequireControls();
    }

    // Settings → "Lights follow the sun": turns the sun automations on or off together.
    public static void MapSunLights(this WebApplication app)
    {
        // POST /api/home/sun-lights  { "enabled": false }
        app.MapPost("/api/home/sun-lights", async (
                SunLightsCommand command, HomeAssistantConnector home, SnapshotStore store, DashboardPoller poller,
                ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
        {
            if (!home.IsConfigured)
            {
                return Results.Problem(title: "Home Assistant isn't set up", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            var ids = (store.Get(home.Key)?.Data as HomeSummary)?.Sun?.Automations.Select(a => a.EntityId).ToList() ?? [];
            if (ids.Count == 0)
            {
                return Results.Problem(title: "No sun automations",
                    detail: "Home Assistant has no automations whose ID starts with automation.sun_. See docs/sun-lights-guide.md.",
                    statusCode: StatusCodes.Status404NotFound);
            }

            try
            {
                await home.SetSunLightsAsync(command.Enabled, ids, ct);
            }
            catch (Exception ex) when (ex is HttpRequestException or SourceException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                logger.LogWarning(ex, "Turning sun lights {State} failed", command.Enabled ? "on" : "off");
                return Results.Problem(title: "Home Assistant didn't do it",
                    detail: SourceErrors.Describe("Home Assistant", ex, ex is TaskCanceledException, 100),
                    statusCode: StatusCodes.Status502BadGateway);
            }

            logger.LogInformation("Sun lights turned {State} from the dashboard", command.Enabled ? "on" : "off");
            await poller.PollNowAsync(home.Key, ct);
            return Results.NoContent();
        })
        .RequireControls();
    }

    // The Music Assistant add-on: restart it, and its "auto update" setting. Which add-on
    // comes from the snapshot (HA's update entity), never from the request.
    public static void MapMusicAssistant(this WebApplication app)
    {
        // POST /api/home/music-assistant/restart
        app.MapPost("/api/home/music-assistant/restart", (
                HomeAssistantConnector home, SnapshotStore store, DashboardPoller poller,
                ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
            AddonCommandAsync(home, store, poller, logger, "Restarted Music Assistant",
                slug => home.RestartAddonAsync(slug, ct), ct))
        .RequireControls();

        // POST /api/home/music-assistant/auto-update  { "enabled": false }
        app.MapPost("/api/home/music-assistant/auto-update", (
                AutoUpdateCommand command, HomeAssistantConnector home, HomeAssistantSocket socket, SnapshotStore store,
                DashboardPoller poller, ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
            AddonCommandAsync(home, store, poller, logger,
                $"Turned Music Assistant auto-update {(command.Enabled ? "on" : "off")}",
                async slug =>
                {
                    await socket.SupervisorAsync($"/addons/{slug}/options", "post",
                        new System.Text.Json.Nodes.JsonObject { ["auto_update"] = command.Enabled }, ct);
                    home.RememberAutoUpdate(command.Enabled);
                }, ct))
        .RequireControls();
    }

    private static async Task<IResult> AddonCommandAsync(
        HomeAssistantConnector home, SnapshotStore store, DashboardPoller poller, ILogger logger,
        string done, Func<string, Task> command, CancellationToken ct)
    {
        if (!home.IsConfigured)
        {
            return Results.Problem(title: "Home Assistant isn't set up", statusCode: StatusCodes.Status503ServiceUnavailable);
        }
        if ((store.Get(home.Key)?.Data as HomeSummary)?.MusicAssistant is not { } ma)
        {
            return Results.Problem(title: "No Music Assistant add-on",
                detail: "Home Assistant has no Music Assistant add-on (no update.* entity for it), so there's nothing to change here.",
                statusCode: StatusCodes.Status404NotFound);
        }

        try
        {
            await command(ma.AddonSlug);
        }
        catch (Exception ex) when (ex is HttpRequestException or SourceException or System.Net.WebSockets.WebSocketException
                                   or TaskCanceledException && !ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "{Action} failed", done);
            return Results.Problem(title: "Home Assistant didn't do it",
                detail: SourceErrors.Describe("Home Assistant", ex, ex is TaskCanceledException, 100),
                statusCode: StatusCodes.Status502BadGateway);
        }

        logger.LogInformation("{Action} from the dashboard", done);
        await poller.PollNowAsync(home.Key, ct);
        return Results.NoContent();
    }

    public static void MapMediaEndpoints(this WebApplication app)
    {
        // POST /api/home/entities/media_player.kitchen/media  { "action": "next" }
        app.MapPost("/api/home/entities/{entityId}/media", (
                string entityId, MediaCommand command, HomeAssistantConnector home, DashboardPoller poller,
                ILogger<HomeAssistantConnector> logger, CancellationToken ct) =>
            HomeAssistantConnector.ValidateMedia(command) is { } why
                ? Task.FromResult(Results.Problem(title: "Can't do that", detail: why, statusCode: StatusCodes.Status400BadRequest))
                : RunAsync(entityId, $"Media {command.Action}", home, poller, logger,
                    home.CanPlayPause, "Only media players can be controlled here",
                    (id, token) => home.MediaAsync(id, command, token), ct))
        .RequireControls();

        // GET /api/home/entities/media_player.kitchen/artwork?v=<key>
        // Album art, fetched from Home Assistant with the API's token. Viewing needs no
        // sign-in, like the rest of the dashboard. The ?v= key changes with each track,
        // so the browser can cache each picture for a day.
        app.MapGet("/api/home/entities/{entityId}/artwork", async (
                string entityId, HomeAssistantConnector home, HttpContext http, CancellationToken ct) =>
        {
            if (!home.IsConfigured) return Results.NotFound();
            var art = await home.GetArtworkAsync(entityId, ct);
            if (art is null) return Results.NotFound();
            http.Response.Headers.CacheControl = "private, max-age=86400";
            return Results.File(art.Value.Bytes, art.Value.ContentType);
        });
    }

    private static IResult? ControlsLightCheck(string entityId, LightCommand command, LightState? light) =>
        entityId.StartsWith("light.", StringComparison.Ordinal) && HomeAssistantConnector.ValidateLight(command, light) is { } why
            ? Results.Problem(title: "Can't set that", detail: why, statusCode: StatusCodes.Status400BadRequest)
            : null;

    // The shared steps of every Home Assistant command: check the ID, call HA, log it,
    // then refresh HA right away so every open screen updates within a second.
    private static async Task<IResult> RunAsync(
        string entityId,
        string verb,
        HomeAssistantConnector home,
        DashboardPoller poller,
        ILogger logger,
        Func<string, bool> allowed,
        string notAllowedMessage,
        Func<string, CancellationToken, Task<bool>> command,
        CancellationToken ct)
    {
        if (!home.IsConfigured)
        {
            return Results.Problem(title: "Home Assistant isn't set up", statusCode: StatusCodes.Status503ServiceUnavailable);
        }
        if (!allowed(entityId))
        {
            return Results.Problem(title: "Can't do that here",
                detail: $"{notAllowedMessage}, and \"{entityId}\" isn't one.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        try
        {
            await command(entityId, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or SourceException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "{Verb} {EntityId} failed", verb, entityId);
            return Results.Problem(title: "Home Assistant didn't do it",
                detail: SourceErrors.Describe("Home Assistant", ex, ex is TaskCanceledException, 100),
                statusCode: StatusCodes.Status502BadGateway);
        }

        // Who did what, for the log: the only audit trail there is.
        logger.LogInformation("{Verb} {EntityId} from the dashboard", verb, entityId);
        await poller.PollNowAsync(home.Key, ct);
        return Results.NoContent();
    }
}

public record SunLightsCommand(bool Enabled);
