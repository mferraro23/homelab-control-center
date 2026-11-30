using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Connectors;

public class PiHoleOptions
{
    public const string Section = "PiHole";

    // e.g. https://pi.hole. Pi-hole is outside the cluster. Plain http:// gets a
    // 308 redirect to https://pi.hole when Pi-hole's HTTPS is on, so go there directly.
    public string? BaseUrl { get; set; }

    // Pi-hole's own CA certificate (tls_ca.crt on the Pi-hole box), so HTTPS to it is
    // trusted without turning certificate checks off. See docs/phase-4-guide.md.
    public string? CaCertificatePath { get; set; }

    // The Pi-hole *app password* (Settings > Web interface / API > Configure app password),
    // not the admin login password. Empty if Pi-hole has no password at all.
    public string? Password { get; set; }

    // How often the heavier extras (24 h history, top lists, allow/deny lists) are
    // re-read. The headline numbers and the "just blocked" feed update every poll.
    public int ExtrasIntervalSeconds { get; set; } = 60;
}

public record PiHoleSummary(
    bool BlockingEnabled,
    long QueriesTotal,
    long QueriesBlocked,
    double PercentBlocked,
    int ActiveClients,
    long DomainsOnBlocklist,
    DateTimeOffset? GravityUpdatedAt)
{
    // Seconds left on a "pause blocking for N minutes", as of this poll. Null when
    // blocking is on, or off with no timer (off until someone turns it back on).
    public double? BlockingTimerSeconds { get; init; }

    // Last 24 hours in 10-minute buckets, oldest first.
    public IReadOnlyList<PiHoleBucket> History { get; init; } = [];

    // The most recently blocked domains, newest first, one entry per domain.
    public IReadOnlyList<PiHoleBlockedQuery> RecentBlocked { get; init; } = [];

    public IReadOnlyList<PiHoleCount> TopBlocked { get; init; } = [];
    public IReadOnlyList<PiHoleCount> TopClients { get; init; } = [];

    // Exact-match domains on Pi-hole's own allow and deny lists (not the blocklists).
    public IReadOnlyList<PiHoleListedDomain> Allowed { get; init; } = [];
    public IReadOnlyList<PiHoleListedDomain> Denied { get; init; } = [];

    // The latest "update blocklists" run started from the dashboard, if any.
    public PiHoleGravityRun? GravityRun { get; init; }
}

public record PiHoleBucket(DateTimeOffset Time, long Total, long Blocked);
public record PiHoleBlockedQuery(string Domain, string Client, DateTimeOffset Time);
public record PiHoleCount(string Name, long Count);
public record PiHoleListedDomain(string Domain, string? Comment, DateTimeOffset? AddedAt);
public record PiHoleGravityRun(bool Running, DateTimeOffset StartedAt, DateTimeOffset? FinishedAt, bool? Succeeded, string? Message);

// Pi-hole v6's REST API. Auth is a session: POST the password to /api/auth, get a
// session ID (sid), send it as the X-FTL-SID header on every request.
//
// The sid is kept and reused. Pi-hole allows only a few sessions at once (webserver.api.max_sessions,
// 16 by default), so logging in on every poll would fill them up and lock out the
// Pi-hole web UI itself. Each use extends the session, so polling keeps it alive;
// when Pi-hole says 401 (it restarted, or the session expired) we log in again once.
//
// Reads (every poll):       stats/summary, dns/blocking, queries (for "just blocked")
// Reads (every minute):     history, stats/top_domains, stats/top_clients, domains/allow|deny/exact
// Writes (signed-in only):  dns/blocking, domains/allow|deny/exact, action/gravity
public partial class PiHoleConnector(
    IHttpClientFactory httpFactory,
    IOptions<PiHoleOptions> options,
    TimeProvider? timeProvider = null) : IDataSource
{
    public const string HttpClientName = "pihole";
    private const string SidHeader = "X-FTL-SID";
    private const string Comment = "Added from the Homelab dashboard";

    // Query statuses that mean "Pi-hole blocked this". Everything else (FORWARDED,
    // CACHE, ...) was answered normally. From Pi-hole v6's /api/queries docs.
    private static readonly HashSet<string> BlockedStatuses =
    [
        "GRAVITY", "REGEX", "DENYLIST", "GRAVITY_CNAME", "REGEX_CNAME", "DENYLIST_CNAME",
        "EXTERNAL_BLOCKED_IP", "EXTERNAL_BLOCKED_NULL", "EXTERNAL_BLOCKED_NXRA", "EXTERNAL_BLOCKED_EDE15",
        "SPECIAL_DOMAIN",
    ];

    private readonly TimeProvider _time = timeProvider ?? TimeProvider.System;
    private readonly SemaphoreSlim _loginLock = new(1, 1);
    private string? _sid;

    // The extras, kept between polls and re-read once a minute (or right after a command).
    private Extras _extras = Extras.Empty;
    private DateTimeOffset? _extrasAt;

    private readonly Lock _gravityLock = new();
    private PiHoleGravityRun? _gravityRun;

    public string Key => "pihole";
    public string DisplayName => "Pi-hole";
    public bool IsConfigured => !string.IsNullOrWhiteSpace(options.Value.BaseUrl);

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        var summary = await GetJsonAsync(http, "api/stats/summary", ct);
        var blocking = await GetJsonAsync(http, "api/dns/blocking", ct);
        var result = Parse(summary, blocking);

        // The feed and the extras are nice to have: if Pi-hole can't serve them (an
        // older version, a slow moment), show the headline numbers anyway.
        var recent = await TryAsync(async () => ParseRecentBlocked(await GetJsonAsync(http, "api/queries?length=200", ct)), ct);
        var now = _time.GetUtcNow();
        if (_extrasAt is null || now - _extrasAt >= TimeSpan.FromSeconds(options.Value.ExtrasIntervalSeconds))
        {
            _extras = await FetchExtrasAsync(http, ct);
            _extrasAt = now;
        }

        return result with
        {
            BlockingTimerSeconds = blocking["timer"] is JsonValue timer ? timer.GetValue<double>() : null,
            RecentBlocked = recent ?? [],
            History = _extras.History,
            TopBlocked = _extras.TopBlocked,
            TopClients = _extras.TopClients,
            Allowed = _extras.Allowed,
            Denied = _extras.Denied,
            GravityRun = _gravityRun,
        };
    }

    private async Task<Extras> FetchExtrasAsync(HttpClient http, CancellationToken ct)
    {
        var history = TryAsync(async () => ParseHistory(await GetJsonAsync(http, "api/history", ct)), ct);
        var topBlocked = TryAsync(async () => ParseCounts(await GetJsonAsync(http, "api/stats/top_domains?blocked=true&count=8", ct), "domains", "domain"), ct);
        var topClients = TryAsync(async () => ParseCounts(await GetJsonAsync(http, "api/stats/top_clients?count=8", ct), "clients", "ip"), ct);
        var allowed = TryAsync(async () => ParseListed(await GetJsonAsync(http, "api/domains/allow/exact", ct)), ct);
        var denied = TryAsync(async () => ParseListed(await GetJsonAsync(http, "api/domains/deny/exact", ct)), ct);
        await Task.WhenAll(history, topBlocked, topClients, allowed, denied);

        // A part that failed keeps its last good value.
        return new Extras(
            await history ?? _extras.History,
            await topBlocked ?? _extras.TopBlocked,
            await topClients ?? _extras.TopClients,
            await allowed ?? _extras.Allowed,
            await denied ?? _extras.Denied);
    }

    private static async Task<T?> TryAsync<T>(Func<Task<T>> read, CancellationToken ct) where T : class
    {
        try
        {
            return await read();
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or SourceException or InvalidOperationException
                                   || ex is OperationCanceledException && !ct.IsCancellationRequested)
        {
            return null;
        }
    }

    private sealed record Extras(
        IReadOnlyList<PiHoleBucket> History,
        IReadOnlyList<PiHoleCount> TopBlocked,
        IReadOnlyList<PiHoleCount> TopClients,
        IReadOnlyList<PiHoleListedDomain> Allowed,
        IReadOnlyList<PiHoleListedDomain> Denied)
    {
        public static Extras Empty { get; } = new([], [], [], [], []);
    }

    // ---------- Parsing (public and static, so tests can feed in real responses) ----------

    public static PiHoleSummary Parse(JsonNode summary, JsonNode blocking)
    {
        var lastUpdate = summary["gravity"]?["last_update"]?.GetValue<long>();
        return new PiHoleSummary(
            // "enabled", "disabled", "failed" or "unknown"; only "enabled" is protecting the network.
            BlockingEnabled: blocking["blocking"]?.GetValue<string>() == "enabled",
            QueriesTotal: summary["queries"]?["total"]?.GetValue<long>() ?? 0,
            QueriesBlocked: summary["queries"]?["blocked"]?.GetValue<long>() ?? 0,
            PercentBlocked: summary["queries"]?["percent_blocked"]?.GetValue<double>() ?? 0,
            ActiveClients: summary["clients"]?["active"]?.GetValue<int>() ?? 0,
            DomainsOnBlocklist: summary["gravity"]?["domains_being_blocked"]?.GetValue<long>() ?? 0,
            GravityUpdatedAt: lastUpdate is > 0 ? DateTimeOffset.FromUnixTimeSeconds(lastUpdate.Value) : null);
    }

    // /api/history: { "history": [ { "timestamp", "total", "blocked", ... }, ... ] }, oldest first.
    public static IReadOnlyList<PiHoleBucket> ParseHistory(JsonNode history) =>
        (history["history"]?.AsArray() ?? [])
        .Where(b => b is not null)
        .Select(b => new PiHoleBucket(
            DateTimeOffset.FromUnixTimeSeconds((long)b!["timestamp"]!.GetValue<double>()),
            b["total"]?.GetValue<long>() ?? 0,
            b["blocked"]?.GetValue<long>() ?? 0))
        .ToList();

    // /api/queries: newest first. Keep blocked ones, one per domain, at most 15.
    public static IReadOnlyList<PiHoleBlockedQuery> ParseRecentBlocked(JsonNode queries) =>
        (queries["queries"]?.AsArray() ?? [])
        .Where(q => q?["status"]?.GetValue<string>() is { } status && BlockedStatuses.Contains(status)
                    && q["domain"] is JsonValue && q["time"] is JsonValue)
        .Select(q => new PiHoleBlockedQuery(
            q!["domain"]!.GetValue<string>(),
            NullIfEmpty(q["client"]?["name"]?.GetValue<string>()) ?? q["client"]?["ip"]?.GetValue<string>() ?? "?",
            DateTimeOffset.FromUnixTimeMilliseconds((long)(q["time"]!.GetValue<double>() * 1000))))
        .DistinctBy(q => q.Domain)
        .Take(15)
        .ToList();

    // /api/stats/top_domains → { "domains": [ { "domain", "count" } ] }
    // /api/stats/top_clients → { "clients": [ { "name", "ip", "count" } ] }; name is often "".
    public static IReadOnlyList<PiHoleCount> ParseCounts(JsonNode node, string listKey, string nameKey) =>
        (node[listKey]?.AsArray() ?? [])
        .Where(item => item is not null)
        .Select(item => new PiHoleCount(
            NullIfEmpty(item!["name"]?.GetValue<string>()) ?? item[nameKey]?.GetValue<string>() ?? "?",
            item["count"]?.GetValue<long>() ?? 0))
        .ToList();

    // /api/domains/allow/exact → { "domains": [ { "domain", "comment", "enabled", "date_added" } ] }
    public static IReadOnlyList<PiHoleListedDomain> ParseListed(JsonNode node) =>
        (node["domains"]?.AsArray() ?? [])
        .Where(d => d?["domain"] is JsonValue && d["enabled"]?.GetValue<bool>() != false)
        .Select(d => new PiHoleListedDomain(
            d!["domain"]!.GetValue<string>(),
            NullIfEmpty(d["comment"]?.GetValue<string>()),
            d["date_added"] is JsonValue added ? DateTimeOffset.FromUnixTimeSeconds((long)added.GetValue<double>()) : null))
        .OrderByDescending(d => d.AddedAt)
        .ToList();

    private static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;

    // ---------- Commands ----------

    // Turn blocking on, or off for a number of seconds (null = until turned back on).
    public async Task SetBlockingAsync(bool enabled, int? seconds, CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var response = await SendWithSessionAsync(http,
            () => new HttpRequestMessage(HttpMethod.Post, "api/dns/blocking")
            {
                Content = JsonContent.Create(new { blocking = enabled, timer = enabled ? null : seconds }),
            }, ct);
        await EnsureWriteSucceededAsync(response, ct);
    }

    // Add a domain to Pi-hole's own allow ("let it through") or deny ("always block") list.
    public async Task AddDomainAsync(DomainList list, string domain, CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var response = await SendWithSessionAsync(http,
            () => new HttpRequestMessage(HttpMethod.Post, $"api/domains/{ListPath(list)}/exact")
            {
                Content = JsonContent.Create(new { domain, comment = Comment, enabled = true }),
            }, ct);
        await EnsureWriteSucceededAsync(response, ct);

        // Pi-hole answers 201 even when it couldn't add the domain, with the reason in
        // processed.errors. Already being on the list is fine; anything else isn't.
        var body = await response.Content.ReadFromJsonAsync<JsonNode>(ct);
        var error = body?["processed"]?["errors"]?.AsArray().FirstOrDefault()?["error"]?.GetValue<string>();
        if (error is not null && !error.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase))
        {
            throw new SourceException($"Pi-hole didn't add {domain}: {error}");
        }
        _extrasAt = null; // show the new list on the next poll
    }

    public async Task RemoveDomainAsync(DomainList list, string domain, CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        using var response = await SendWithSessionAsync(http,
            () => new HttpRequestMessage(HttpMethod.Delete, $"api/domains/{ListPath(list)}/exact/{Uri.EscapeDataString(domain)}"), ct);
        // Not on the list: nothing to remove, which is what was asked for.
        if (response.StatusCode != HttpStatusCode.NotFound) await EnsureWriteSucceededAsync(response, ct);
        _extrasAt = null;
    }

    private static string ListPath(DomainList list) => list == DomainList.Allow ? "allow" : "deny";

    // Re-download every blocklist and rebuild Pi-hole's database ("gravity"). Takes from
    // seconds to a few minutes, so it runs in the background: this returns false if a run
    // is already going, true once one has started. onFinished runs when it's done (the
    // endpoint uses it to refresh every screen).
    public bool StartGravityUpdate(Func<Task> onFinished)
    {
        lock (_gravityLock)
        {
            if (_gravityRun?.Running == true) return false;
            _gravityRun = new PiHoleGravityRun(true, _time.GetUtcNow(), null, null, null);
        }

        _ = Task.Run(async () =>
        {
            PiHoleGravityRun finished;
            try
            {
                var lastLine = await RunGravityAsync();
                finished = _gravityRun! with { Running = false, FinishedAt = _time.GetUtcNow(), Succeeded = true, Message = lastLine };
            }
            catch (Exception ex)
            {
                finished = _gravityRun! with
                {
                    Running = false,
                    FinishedAt = _time.GetUtcNow(),
                    Succeeded = false,
                    Message = SourceErrors.Describe("Pi-hole", ex, ex is OperationCanceledException, 600),
                };
            }
            lock (_gravityLock) _gravityRun = finished;
            _extrasAt = null;
            try { await onFinished(); } catch { /* a refresh failing isn't worth crashing over */ }
        });
        return true;
    }

    // Pi-hole streams gravity's progress as text and closes the response when it's done.
    private async Task<string?> RunGravityAsync()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(10));
        var http = httpFactory.CreateClient(HttpClientName);
        using var response = await SendWithSessionAsync(http,
            () => new HttpRequestMessage(HttpMethod.Post, "api/action/gravity"), timeout.Token, HttpCompletionOption.ResponseHeadersRead);
        await EnsureWriteSucceededAsync(response, timeout.Token);

        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync(timeout.Token));
        string? lastLine = null;
        while (await reader.ReadLineAsync(timeout.Token) is { } line)
        {
            var clean = AnsiCodes().Replace(line, "").Trim();
            if (clean.Length > 0) lastLine = clean;
        }
        return lastLine;
    }

    [GeneratedRegex(@"\x1B\[[0-9;]*[A-Za-z]|\[[✓✗i]\]\s*")]
    private static partial Regex AnsiCodes();

    // A plausible DNS name: letters, digits, '-' and '_', dot-separated, up to 253 characters.
    // Returns the cleaned-up name (lower case, no trailing dot), or null if it isn't one.
    public static string? NormalizeDomain(string? input)
    {
        var domain = input?.Trim().TrimEnd('.').ToLowerInvariant();
        return domain is { Length: > 0 and <= 253 } && DomainPattern().IsMatch(domain) ? domain : null;
    }

    [GeneratedRegex(@"^([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$")]
    private static partial Regex DomainPattern();

    private static async Task EnsureWriteSucceededAsync(HttpResponseMessage response, CancellationToken ct)
    {
        if (response.IsSuccessStatusCode) return;
        var detail = await response.Content.ReadAsStringAsync(ct);
        string? reason = null;
        try { reason = JsonNode.Parse(detail)?["error"]?["message"]?.GetValue<string>(); } catch (JsonException) { }
        throw response.StatusCode switch
        {
            HttpStatusCode.Unauthorized => new SourceException("Pi-hole rejected the app password (401). Check PiHole__Password."),
            HttpStatusCode.Forbidden => new SourceException(
                "Pi-hole refused (403). It may not let app-password sessions change this; see docs/pihole-controls-guide.md."),
            _ => new SourceException($"Pi-hole returned HTTP {(int)response.StatusCode}{(reason is null ? "." : $": {reason}")}"),
        };
    }

    // ---------- Session handling ----------

    private async Task<JsonNode> GetJsonAsync(HttpClient http, string path, CancellationToken ct)
    {
        using var response = await SendWithSessionAsync(http, () => new HttpRequestMessage(HttpMethod.Get, path), ct);
        return await ReadAsync(response, ct);
    }

    private async Task<JsonNode> ReadAsync(HttpResponseMessage response, CancellationToken ct)
    {
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            throw new SourceException(string.IsNullOrEmpty(options.Value.Password)
                ? "Pi-hole needs a password (401). Set PiHole__Password to a Pi-hole app password."
                : "Pi-hole rejected the app password (401). Check PiHole__Password.");
        }
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonNode>(ct)
            ?? throw new JsonException("Empty response");
    }

    // Sends with our session. On a 401 (session gone), logs in again and retries once.
    // makeRequest builds a fresh request each time: a request can only be sent once.
    private async Task<HttpResponseMessage> SendWithSessionAsync(
        HttpClient http, Func<HttpRequestMessage> makeRequest, CancellationToken ct,
        HttpCompletionOption completion = HttpCompletionOption.ResponseContentRead)
    {
        var response = await SendOnceAsync(http, makeRequest, ct, completion);
        if (response.StatusCode != HttpStatusCode.Unauthorized) return response;

        response.Dispose();
        _sid = null;
        return await SendOnceAsync(http, makeRequest, ct, completion);
    }

    private async Task<HttpResponseMessage> SendOnceAsync(
        HttpClient http, Func<HttpRequestMessage> makeRequest, CancellationToken ct, HttpCompletionOption completion)
    {
        var sid = await EnsureSessionAsync(http, ct);
        using var request = makeRequest();
        if (sid is not null) request.Headers.Add(SidHeader, sid);
        return await http.SendAsync(request, completion, ct);
    }

    // Returns the session ID to send, or null when Pi-hole has no password.
    private async Task<string?> EnsureSessionAsync(HttpClient http, CancellationToken ct)
    {
        var password = options.Value.Password;
        if (string.IsNullOrEmpty(password)) return null;
        if (_sid is not null) return _sid;

        // Two polls failing at once shouldn't open two sessions.
        await _loginLock.WaitAsync(ct);
        try
        {
            if (_sid is not null) return _sid;

            using var response = await http.PostAsJsonAsync("api/auth", new { password }, ct);
            if (response.StatusCode == HttpStatusCode.Unauthorized)
            {
                throw new SourceException("Pi-hole rejected the app password (401). Check PiHole__Password.");
            }
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                throw new SourceException("Pi-hole has no free API sessions (429). Old sessions expire after 30 minutes, or clear them in Pi-hole's web UI.");
            }
            response.EnsureSuccessStatusCode();

            var body = await response.Content.ReadFromJsonAsync<JsonNode>(ct);
            _sid = body?["session"]?["sid"]?.GetValue<string>()
                ?? throw new SourceException("Pi-hole accepted the login but sent no session ID.");
            return _sid;
        }
        finally
        {
            _loginLock.Release();
        }
    }
}

public enum DomainList { Allow, Deny }
