using System.Collections.Concurrent;

namespace api.Sources;

// What the dashboard knows about one source right now.
public record SourceState(
    bool Configured,
    object? Data, // last good answer, kept when a later poll fails so the UI can show it as stale
    string? Error, // why the most recent poll failed; null after a success
    DateTimeOffset? UpdatedAt, // when Data was fetched
    DateTimeOffset? CheckedAt) // when the source was last asked, success or not
{
    public static SourceState NotConfigured { get; } = new(false, null, null, null, null);
    public static SourceState Pending { get; } = new(true, null, null, null, null);
}

// The latest snapshot of every source, held in memory. The poller writes it; the
// SignalR hub and the REST endpoints read it. A singleton, so five browser tabs
// share one set of polls instead of each hammering Pi-hole.
public class SnapshotStore
{
    private readonly ConcurrentDictionary<string, SourceState> _states = new();

    public void Set(string key, SourceState state) => _states[key] = state;

    public SourceState? Get(string key) => _states.TryGetValue(key, out var state) ? state : null;

    // A copy, keyed by source ("cluster", "pihole", ...). Sorted so the JSON is stable.
    public IReadOnlyDictionary<string, SourceState> All() =>
        new SortedDictionary<string, SourceState>(_states);
}
