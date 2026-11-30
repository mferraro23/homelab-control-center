namespace api.Sources;

// One thing the dashboard reads from: the cluster, Pi-hole, Uptime Kuma, Home Assistant.
// The poller only knows this interface, so adding a source later means writing one
// class and registering it in Program.cs; nothing else changes.
public interface IDataSource
{
    // The name the UI uses for this source's slice of the snapshot ("pihole").
    string Key { get; }

    // Display name for messages ("Pi-hole").
    string DisplayName { get; }

    // False when its address (or token) isn't set. The poller skips it and the UI
    // says "not set up" instead of showing an error: on a laptop without a token,
    // that's expected, not a failure.
    bool IsConfigured { get; }

    // Ask the source for fresh data. Throws on failure; the poller turns the
    // exception into a message for the UI (see SourceErrors).
    Task<object> FetchAsync(CancellationToken ct);
}

// A failure the connector already explained in words a person can act on
// ("Pi-hole rejected the password"). The poller shows the message as-is.
public class SourceException(string message, Exception? inner = null) : Exception(message, inner);
