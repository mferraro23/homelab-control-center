using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Connectors;

public class UptimeKumaOptions
{
    public const string Section = "UptimeKuma";

    // Kuma runs in the cluster, so use its Service address, not https://kuma.lan
    // (the pod doesn't trust the home CA). e.g. http://uptime-kuma.uptime-kuma.svc:3001
    public string? BaseUrl { get; set; }

    // The slug of the public status page to read (kuma.lan/status/<slug>).
    public string StatusPageSlug { get; set; } = "home";
}

public record UptimeMonitor(
    int Id,
    string Name,
    string Group,
    string Status, // "up", "down", "pending", "maintenance" or "unknown"
    string? Message,
    int? PingMs,
    DateTimeOffset? CheckedAt,
    double? Uptime24h) // 0 to 1
{
    // The last few heartbeats, oldest first: the tiles draw them as a latency sparkline.
    public IReadOnlyList<UptimeBeat> Recent { get; init; } = [];
}

public record UptimeBeat(string Status, int? PingMs);

public record UptimeSummary(string Title, IReadOnlyList<UptimeMonitor> Monitors);

// Reads the JSON behind a Kuma *status page*. A public status page needs no login,
// which is why we use it instead of Kuma's Socket.IO admin API. The catch: only
// monitors you've added to that status page show up here.
//
// Two calls:
//   GET /api/status-page/<slug>            the page's groups and which monitors are in them
//   GET /api/status-page/heartbeat/<slug>  recent heartbeats and 24 h uptime per monitor
public class UptimeKumaConnector(IHttpClientFactory httpFactory, IOptions<UptimeKumaOptions> options) : IDataSource
{
    public const string HttpClientName = "uptimekuma";

    public string Key => "uptime";
    public string DisplayName => "Uptime Kuma";
    public bool IsConfigured => !string.IsNullOrWhiteSpace(options.Value.BaseUrl);

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        var slug = Uri.EscapeDataString(options.Value.StatusPageSlug);
        var page = await GetJsonAsync(http, $"api/status-page/{slug}", ct);
        var heartbeats = await GetJsonAsync(http, $"api/status-page/heartbeat/{slug}", ct);
        return Parse(page, heartbeats);
    }

    private async Task<JsonNode> GetJsonAsync(HttpClient http, string path, CancellationToken ct)
    {
        using var response = await http.GetAsync(path, ct);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            throw new SourceException(
                $"Uptime Kuma has no status page \"{options.Value.StatusPageSlug}\" (404). Check UptimeKuma__StatusPageSlug.");
        }
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonNode>(ct) ?? throw new JsonException("Empty response");
    }

    public static UptimeSummary Parse(JsonNode page, JsonNode heartbeats)
    {
        var monitors = new List<UptimeMonitor>();
        foreach (var group in page["publicGroupList"]?.AsArray() ?? [])
        {
            var groupName = group?["name"]?.GetValue<string>() ?? "";
            foreach (var monitor in group?["monitorList"]?.AsArray() ?? [])
            {
                if (monitor is null) continue;
                var id = monitor["id"]!.GetValue<int>();
                // The newest heartbeat is the last one in the list.
                var beats = heartbeats["heartbeatList"]?[id.ToString(CultureInfo.InvariantCulture)]?.AsArray() ?? [];
                var latest = beats.LastOrDefault();
                var uptime = heartbeats["uptimeList"]?[$"{id}_24"];

                monitors.Add(new UptimeMonitor(
                    Id: id,
                    Name: monitor["name"]?.GetValue<string>() ?? $"Monitor {id}",
                    Group: groupName,
                    Status: StatusName(latest?["status"]?.GetValue<int>()),
                    Message: NullIfEmpty(latest?["msg"]?.GetValue<string>()),
                    PingMs: Ping(latest?["ping"]),
                    CheckedAt: ParseTime(latest?["time"]?.GetValue<string>()),
                    Uptime24h: uptime is JsonValue value ? value.GetValue<double>() : null)
                {
                    Recent = beats.TakeLast(RecentBeats).Where(b => b is not null)
                        .Select(b => new UptimeBeat(StatusName(b!["status"]?.GetValue<int>()), Ping(b["ping"])))
                        .ToList(),
                });
            }
        }

        return new UptimeSummary(
            Title: page["config"]?["title"]?.GetValue<string>() ?? "Status",
            Monitors: monitors);
    }

    private const int RecentBeats = 30;

    private static int? Ping(JsonNode? ping) => ping is JsonValue value ? (int)Math.Round(value.GetValue<double>()) : null;

    // Kuma's heartbeat status codes.
    public static string StatusName(int? status) => status switch
    {
        0 => "down",
        1 => "up",
        2 => "pending",
        3 => "maintenance",
        _ => "unknown", // no heartbeat yet
    };

    // Kuma sends "2026-11-30 14:02:11.123", in UTC but without saying so.
    public static DateTimeOffset? ParseTime(string? text) =>
        DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var time)
            ? time
            : null;

    private static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;
}
