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
        app.MapPost("/api/home/entities/{entityId}/toggle", async (
            string entityId,
            HomeAssistantConnector home,
            DashboardPoller poller,
            ILogger<HomeAssistantConnector> logger,
            CancellationToken ct) =>
        {
            if (!home.IsConfigured)
            {
                return Results.Problem(title: "Home Assistant isn't set up", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
            if (!home.CanToggle(entityId))
            {
                return Results.Problem(title: "Can't toggle that",
                    detail: $"Only lights, switches, fans and toggle helpers can be toggled, and \"{entityId}\" isn't one.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            try
            {
                await home.ToggleAsync(entityId, ct);
            }
            catch (Exception ex) when (ex is HttpRequestException or SourceException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                logger.LogWarning(ex, "Toggling {EntityId} failed", entityId);
                return Results.Problem(title: "Home Assistant didn't do it",
                    detail: SourceErrors.Describe("Home Assistant", ex, ex is TaskCanceledException, 100),
                    statusCode: StatusCodes.Status502BadGateway);
            }

            // Who did what, for the log: the only audit trail there is.
            logger.LogInformation("Toggled {EntityId} from the dashboard", entityId);

            // Refresh Home Assistant now and push it, so every open screen updates at once.
            await poller.PollNowAsync(home.Key, ct);
            return Results.NoContent();
        })
        .RequireControls();
    }
}
