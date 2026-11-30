using api.Connectors;

namespace api.Sources;

// The answer to "is the cluster healthy?", for machines (Uptime Kuma), not people.
// A machine only reads the status code, so the code carries the verdict:
//   200: every node is Ready, and the data is fresh
//   503: anything else, with a one-line reason in the body for the alert text
public record ClusterHealthReport(
    string Status, // "Healthy", "Unhealthy", "Stale", "Unreachable" or "Unknown"
    string Detail,
    IReadOnlyList<string> UnhealthyNodes)
{
    [System.Text.Json.Serialization.JsonIgnore] // the status code already says it
    public bool IsHealthy => Status == "Healthy";
}

public static class ClusterHealth
{
    // Answers from the poller's snapshot, never by calling Kubernetes itself, so a
    // monitor checking every minute costs nothing extra.
    //
    // maxAge matters: if the poller stopped getting answers, the last snapshot might
    // still say "all Ready". Old good news isn't good news, so stale data is a 503.
    public static ClusterHealthReport Evaluate(SourceState? state, DateTimeOffset now, TimeSpan maxAge)
    {
        if (state?.Data is not IReadOnlyList<NodeSummary> nodes)
        {
            return state?.Error is { } error
                ? new("Unreachable", error, [])
                : new("Unknown", "No node data yet. The API may have just started.", []);
        }

        if (state.UpdatedAt is not { } updatedAt || now - updatedAt > maxAge)
        {
            var age = state.UpdatedAt is { } at ? $"{(int)(now - at).TotalSeconds} s" : "unknown time";
            return new("Stale", $"Node data is {age} old. Last error: {state.Error ?? "none"}", []);
        }

        var unhealthy = nodes.Where(n => n.Status != "Ready").OrderBy(n => n.Name).ToList();
        if (nodes.Count == 0)
        {
            return new("Unhealthy", "Kubernetes reported no nodes.", []);
        }
        if (unhealthy.Count > 0)
        {
            var reasons = unhealthy.Select(n => n.StatusMessage is null ? $"{n.Name} {n.Status}" : $"{n.Name} {n.Status}: {n.StatusMessage}");
            return new("Unhealthy", string.Join("; ", reasons), unhealthy.Select(n => n.Name).ToList());
        }
        return new("Healthy", $"All {nodes.Count} nodes Ready.", []);
    }
}
