using System.Net;
using k8s.Autorest;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Options;

namespace api.Sources;

public class PollingOptions
{
    public const string Section = "Polling";

    // Off in tests, so they don't call a real cluster or Pi-hole.
    public bool Enabled { get; set; } = true;

    // How often every source is asked for fresh data.
    public int IntervalSeconds { get; set; } = 10;

    // How long one source may take before that poll counts as failed. Shorter than
    // the interval, so one slow source can't delay the next round.
    public int TimeoutSeconds { get; set; } = 8;
}

// Runs for the life of the app: every few seconds, asks every source for fresh
// data, saves it in the SnapshotStore, and pushes the whole snapshot to every open
// browser over SignalR. Polling happens once, here, however many tabs are open.
public class DashboardPoller(
    IEnumerable<IDataSource> sources,
    SnapshotStore store,
    IHubContext<DashboardHub> hub,
    IOptions<PollingOptions> options,
    TimeProvider time,
    ILogger<DashboardPoller> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled)
        {
            logger.LogInformation("Polling is turned off (Polling:Enabled = false)");
            return;
        }

        foreach (var source in sources)
        {
            store.Set(source.Key, source.IsConfigured ? SourceState.Pending : SourceState.NotConfigured);
        }

        // PeriodicTimer ticks on a fixed schedule and never overlaps: if a round
        // runs long, the next tick waits for it instead of piling up.
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(options.Value.IntervalSeconds), time);
        do
        {
            await PollOnceAsync(stoppingToken);
        }
        while (await WaitForNextTickAsync(timer, stoppingToken));
    }

    private static async Task<bool> WaitForNextTickAsync(PeriodicTimer timer, CancellationToken ct)
    {
        try
        {
            return await timer.WaitForNextTickAsync(ct);
        }
        catch (OperationCanceledException)
        {
            return false; // the app is shutting down
        }
    }

    // Poll one source right away and push the result, instead of waiting up to a full
    // interval. Used after a command (a light toggle), so the switch on screen moves
    // within a second rather than ten.
    public async Task PollNowAsync(string key, CancellationToken ct)
    {
        var source = sources.FirstOrDefault(s => s.Key == key && s.IsConfigured);
        if (source is null) return;
        await PollSourceAsync(source, ct);
        await hub.Clients.All.SendAsync(DashboardHub.SnapshotMessage, store.All(), ct);
    }

    // One round: every configured source in parallel, then one push to the browsers.
    // Public so tests can run a round without waiting for the timer.
    public async Task PollOnceAsync(CancellationToken stoppingToken)
    {
        await Task.WhenAll(sources.Where(s => s.IsConfigured).Select(s => PollSourceAsync(s, stoppingToken)));
        if (stoppingToken.IsCancellationRequested) return;

        try
        {
            await hub.Clients.All.SendAsync(DashboardHub.SnapshotMessage, store.All(), stoppingToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Couldn't push the snapshot to browsers");
        }
    }

    private async Task PollSourceAsync(IDataSource source, CancellationToken stoppingToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(options.Value.TimeoutSeconds));
        var previous = store.Get(source.Key) ?? SourceState.Pending;
        var now = time.GetUtcNow();

        try
        {
            var data = await source.FetchAsync(timeout.Token);
            store.Set(source.Key, new SourceState(true, data, null, now, now));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Shutting down: not the source's fault.
        }
        catch (Exception ex)
        {
            var message = SourceErrors.Describe(source.DisplayName, ex, timeout.IsCancellationRequested, options.Value.TimeoutSeconds);
            // Log a failure once when it starts, not every 10 seconds while it lasts.
            if (previous.Error != message)
            {
                logger.LogWarning(ex, "{Source} poll failed: {Message}", source.DisplayName, message);
            }
            store.Set(source.Key, previous with { Error = message, CheckedAt = now });
        }
    }
}

// Turns an exception into one sentence for the UI. Details (stack traces, inner
// exceptions) go to the log; the browser only gets what's useful to a person.
public static class SourceErrors
{
    public static string Describe(string source, Exception ex, bool timedOut, int timeoutSeconds) => ex switch
    {
        SourceException => ex.Message,
        OperationCanceledException when timedOut => $"{source} didn't answer within {timeoutSeconds} s.",
        HttpRequestException { StatusCode: { } status } => $"{source} returned HTTP {(int)status}.",
        HttpRequestException { InnerException: System.Security.Authentication.AuthenticationException } =>
            $"{source}'s HTTPS certificate isn't trusted by the API. Set its CaCertificatePath (see docs/phase-4-guide.md, \"Trusting a private CA\").",
        HttpRequestException => $"Couldn't reach {source}: {ex.Message}",
        HttpOperationException { Response.StatusCode: HttpStatusCode.Unauthorized } =>
            $"{source} rejected our credentials (401).",
        HttpOperationException { Response.StatusCode: HttpStatusCode.Forbidden } =>
            $"{source} denied access (403). Check RBAC.",
        HttpOperationException op => $"{source} returned HTTP {(int)op.Response.StatusCode}.",
        System.Text.Json.JsonException => $"{source} sent a response we couldn't read. Has its API changed?",
        _ => $"{source} failed: {ex.Message}",
    };
}
