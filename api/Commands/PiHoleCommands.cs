using api.Auth;
using api.Connectors;
using api.Sources;

namespace api.Commands;

// Pi-hole controls. Like the Home Assistant ones, every endpoint needs the dashboard
// sign-in and its own page's request header (RequireControls), logs who did what,
// and refreshes Pi-hole right away so every open screen shows the change.
public static class PiHoleCommands
{
    // The pause lengths the UI offers, plus "until I turn it back on" (null).
    public static readonly int[] AllowedPauseMinutes = [5, 30, 60];

    public record BlockingCommand(bool Enabled, int? Minutes);
    public record DomainCommand(string? Domain);

    public static void MapPiHoleCommands(this WebApplication app)
    {
        // POST /api/pihole/blocking  { "enabled": false, "minutes": 5 }   pause for 5 minutes
        //                            { "enabled": true }                   resume
        app.MapPost("/api/pihole/blocking", (BlockingCommand command, PiHoleConnector pihole, DashboardPoller poller,
                ILogger<PiHoleConnector> logger, CancellationToken ct) =>
        {
            if (!command.Enabled && command.Minutes is { } minutes && !AllowedPauseMinutes.Contains(minutes))
            {
                return Task.FromResult(Problem400("Can't pause for that long",
                    $"Pause for {string.Join(", ", AllowedPauseMinutes)} minutes, or leave minutes out to pause until resumed."));
            }
            var what = command.Enabled ? "Resumed blocking"
                : command.Minutes is { } m ? $"Paused blocking for {m} min" : "Paused blocking until resumed";
            return RunAsync(what, pihole, poller, logger,
                token => pihole.SetBlockingAsync(command.Enabled, command.Minutes * 60, token), ct);
        })
        .RequireControls();

        // POST /api/pihole/domains/allow/add     { "domain": "example.com" }
        // POST /api/pihole/domains/allow/remove  { "domain": "example.com" }
        // POST /api/pihole/domains/deny/add|remove
        app.MapPost("/api/pihole/domains/{list}/{action}", (string list, string action, DomainCommand command,
                PiHoleConnector pihole, DashboardPoller poller, ILogger<PiHoleConnector> logger, CancellationToken ct) =>
        {
            DomainList? which = list switch { "allow" => DomainList.Allow, "deny" => DomainList.Deny, _ => null };
            if (which is null || action is not ("add" or "remove"))
            {
                return Task.FromResult(Results.NotFound());
            }
            if (PiHoleConnector.NormalizeDomain(command.Domain) is not { } domain)
            {
                return Task.FromResult(Problem400("That isn't a domain", "Enter a name like ads.example.com."));
            }
            var verb = action == "add" ? $"Added {domain} to the {list} list" : $"Removed {domain} from the {list} list";
            return RunAsync(verb, pihole, poller, logger,
                token => action == "add"
                    ? pihole.AddDomainAsync(which.Value, domain, token)
                    : pihole.RemoveDomainAsync(which.Value, domain, token), ct);
        })
        .RequireControls();

        // POST /api/pihole/gravity  starts "update blocklists" in the background (202).
        // The snapshot's gravityRun says when it's running and how it went.
        app.MapPost("/api/pihole/gravity", async (PiHoleConnector pihole, DashboardPoller poller,
                ILogger<PiHoleConnector> logger, CancellationToken ct) =>
        {
            if (!pihole.IsConfigured) return NotSetUp();
            var started = pihole.StartGravityUpdate(() => poller.PollNowAsync(pihole.Key, CancellationToken.None));
            if (!started)
            {
                return Results.Problem(title: "Already updating", detail: "A blocklist update is already running.",
                    statusCode: StatusCodes.Status409Conflict);
            }
            logger.LogInformation("Started a blocklist update from the dashboard");
            await poller.PollNowAsync(pihole.Key, ct); // so the spinner shows everywhere at once
            return Results.Accepted();
        })
        .RequireControls();
    }

    private static IResult Problem400(string title, string detail) =>
        Results.Problem(title: title, detail: detail, statusCode: StatusCodes.Status400BadRequest);

    private static IResult NotSetUp() =>
        Results.Problem(title: "Pi-hole isn't set up", statusCode: StatusCodes.Status503ServiceUnavailable);

    private static async Task<IResult> RunAsync(string what, PiHoleConnector pihole, DashboardPoller poller,
        ILogger logger, Func<CancellationToken, Task> command, CancellationToken ct)
    {
        if (!pihole.IsConfigured) return NotSetUp();
        try
        {
            await command(ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or SourceException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "{What} failed", what);
            return Results.Problem(title: "Pi-hole didn't do it",
                detail: SourceErrors.Describe("Pi-hole", ex, ex is TaskCanceledException, 100),
                statusCode: StatusCodes.Status502BadGateway);
        }

        logger.LogInformation("{What} from the dashboard", what);
        await poller.PollNowAsync(pihole.Key, ct);
        return Results.NoContent();
    }
}
