using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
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
}

public record PiHoleSummary(
    bool BlockingEnabled,
    long QueriesTotal,
    long QueriesBlocked,
    double PercentBlocked,
    int ActiveClients,
    long DomainsOnBlocklist,
    DateTimeOffset? GravityUpdatedAt);

// Pi-hole v6's REST API. Auth is a session: POST the password to /api/auth, get a
// session ID (sid), send it as the X-FTL-SID header on every request.
//
// The sid is kept and reused. Pi-hole allows only a few sessions at once (webserver.api.max_sessions,
// 16 by default), so logging in on every poll would fill them up and lock out the
// Pi-hole web UI itself. Each use extends the session, so polling keeps it alive;
// when Pi-hole says 401 (it restarted, or the session expired) we log in again once.
public class PiHoleConnector(IHttpClientFactory httpFactory, IOptions<PiHoleOptions> options) : IDataSource
{
    public const string HttpClientName = "pihole";
    private const string SidHeader = "X-FTL-SID";

    private readonly SemaphoreSlim _loginLock = new(1, 1);
    private string? _sid;

    public string Key => "pihole";
    public string DisplayName => "Pi-hole";
    public bool IsConfigured => !string.IsNullOrWhiteSpace(options.Value.BaseUrl);

    public async Task<object> FetchAsync(CancellationToken ct)
    {
        var http = httpFactory.CreateClient(HttpClientName);
        var summary = await GetJsonAsync(http, "api/stats/summary", ct);
        var blocking = await GetJsonAsync(http, "api/dns/blocking", ct);
        return Parse(summary, blocking);
    }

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

    private async Task<JsonNode> GetJsonAsync(HttpClient http, string path, CancellationToken ct)
    {
        using var response = await SendWithSessionAsync(http, path, ct);
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            // Our session is gone. Log in again and retry, once.
            _sid = null;
            using var retry = await SendWithSessionAsync(http, path, ct);
            return await ReadAsync(retry, ct);
        }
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

    private async Task<HttpResponseMessage> SendWithSessionAsync(HttpClient http, string path, CancellationToken ct)
    {
        var sid = await EnsureSessionAsync(http, ct);
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (sid is not null) request.Headers.Add(SidHeader, sid);
        return await http.SendAsync(request, ct);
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
