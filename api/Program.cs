using api.Auth;
using api.Commands;
using api.Connectors;
using api.Sources;
using k8s;
using k8s.Autorest;
using Microsoft.Extensions.Options;
using System.Net;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<IKubernetes>(_ =>
    {
        var kubeConfig = KubernetesClientConfiguration.BuildDefaultConfig();
        return new Kubernetes(kubeConfig);
    }
);
builder.Services.AddSingleton<ClusterConnector>();
builder.Services.AddProblemDetails();

// ---------- Phase 4: data sources, the poller, and live updates ----------
//
// Settings come from configuration: appsettings.json, then user-secrets on a
// laptop, then environment variables in the pod. In an environment variable the
// ":" becomes "__", so PiHole:Password is PiHole__Password (see deploy/deployment.yaml).
builder.Services.Configure<PollingOptions>(builder.Configuration.GetSection(PollingOptions.Section));
builder.Services.Configure<PiHoleOptions>(builder.Configuration.GetSection(PiHoleOptions.Section));
builder.Services.Configure<UptimeKumaOptions>(builder.Configuration.GetSection(UptimeKumaOptions.Section));
builder.Services.Configure<HomeAssistantOptions>(builder.Configuration.GetSection(HomeAssistantOptions.Section));
builder.Services.Configure<NewsOptions>(builder.Configuration.GetSection(NewsOptions.Section));
builder.Services.Configure<SportsNewsOptions>(builder.Configuration.GetSection(SportsNewsOptions.Section));
builder.Services.Configure<SportsOptions>(builder.Configuration.GetSection(SportsOptions.Section));

// One named HttpClient per source, from IHttpClientFactory, which reuses connections
// safely. Each gets its base address from its options.
builder.Services.AddHttpClient(PiHoleConnector.HttpClientName, (sp, http) =>
        http.BaseAddress = BaseAddress(sp.GetRequiredService<IOptions<PiHoleOptions>>().Value.BaseUrl))
    .ConfigurePrimaryHttpMessageHandler(sp =>
        TrustedCa.CreateHandler(sp.GetRequiredService<IOptions<PiHoleOptions>>().Value.CaCertificatePath));
builder.Services.AddHttpClient(UptimeKumaConnector.HttpClientName, (sp, http) =>
    http.BaseAddress = BaseAddress(sp.GetRequiredService<IOptions<UptimeKumaOptions>>().Value.BaseUrl));
builder.Services.AddHttpClient(HomeAssistantConnector.HttpClientName, (sp, http) =>
        http.BaseAddress = BaseAddress(sp.GetRequiredService<IOptions<HomeAssistantOptions>>().Value.BaseUrl))
    .ConfigurePrimaryHttpMessageHandler(sp =>
        TrustedCa.CreateHandler(sp.GetRequiredService<IOptions<HomeAssistantOptions>>().Value.CaCertificatePath));
// Public RSS feeds. A short timeout per feed, so one slow site is skipped instead of
// using up the poll's whole time limit, and a size cap (OpenAI's feed is ~1 MB).
builder.Services.AddHttpClient(NewsConnector.HttpClientName, http =>
{
    http.Timeout = TimeSpan.FromSeconds(6);
    http.MaxResponseContentBufferSize = 4 * 1024 * 1024;
    http.DefaultRequestHeaders.UserAgent.ParseAdd("homelab-control-center/1.0");
});

// ESPN's scoreboard for the Sports page. Asked on demand (see /api/sports/games), not polled.
builder.Services.AddHttpClient(SportsConnector.HttpClientName, http =>
{
    http.BaseAddress = new Uri(SportsConnector.BaseUrl);
    http.Timeout = TimeSpan.FromSeconds(8);
    http.MaxResponseContentBufferSize = 8 * 1024 * 1024;
    http.DefaultRequestHeaders.UserAgent.ParseAdd("homelab-control-center/1.0");
});
builder.Services.AddSingleton<SportsConnector>();

// Every source the poller reads. Adding one = one class + one line here.
builder.Services.AddSingleton<IDataSource, ClusterSource>();
// Pi-hole too: its controls (pause, allow/deny, update blocklists) use the same
// connector, and so the same login session, as the poller.
builder.Services.AddSingleton<PiHoleConnector>();
builder.Services.AddSingleton<IDataSource>(sp => sp.GetRequiredService<PiHoleConnector>());
builder.Services.AddSingleton<IDataSource, UptimeKumaConnector>();
// Home Assistant is also used directly by the command endpoints, so it's registered
// as itself too, and the IDataSource entry points at that same instance.
builder.Services.AddSingleton<HomeAssistantConnector>();
builder.Services.AddSingleton<IDataSource>(sp => sp.GetRequiredService<HomeAssistantConnector>());
// HA's WebSocket, for the one add-on setting its REST API can't change (auto update).
builder.Services.AddSingleton<HomeAssistantSocket>();
// Weather for the board, from Home Assistant's weather entity (same address and token).
builder.Services.AddSingleton<IDataSource, WeatherConnector>();
// Tech and AI headlines for the board, from public RSS feeds (News:Enabled to turn off).
builder.Services.AddSingleton<IDataSource, NewsConnector>();
// Sports headlines for the Sports page's left column (same code, ESPN and CBS Sports feeds).
builder.Services.AddSingleton<IDataSource, SportsNewsConnector>();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<SnapshotStore>();
// The poller runs in the background (hosted service), and command endpoints ask it to
// refresh right away, so it's one shared instance registered both ways.
builder.Services.AddSingleton<DashboardPoller>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<DashboardPoller>());
builder.Services.AddSignalR();

// ---------- Sign-in for controls (viewing stays open). See api/Auth/ControlsAuth.cs ----------
builder.Services.AddControlsAuth(builder.Configuration);

var app = builder.Build();

// In production the API also serves the built React app from wwwroot/ (the
// Dockerfile copies it there), so one container holds the whole app and the
// browser talks to a single origin: no CORS, same as the Vite proxy in dev.
// In dev there's no wwwroot and Vite serves the UI instead; these just find nothing.
//
// UseDefaultFiles turns "/" into "/index.html"; UseStaticFiles then serves it.
// The UI navigates with "#/settings"-style URLs, which never reach the server,
// so no "fall back to index.html" route is needed.
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        // Vite names bundles after their content (index-Bap4y7mc.js), so a file in
        // /assets/ never changes: let browsers keep it for a year. index.html must
        // always be re-checked, or a wall tablet would keep running an old version
        // after a deploy.
        context.Context.Response.Headers.CacheControl =
            context.Context.Request.Path.StartsWithSegments("/assets")
                ? "public, max-age=31536000, immutable"
                : "no-cache";
    },
});

app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/api/health", () => Results.Ok(new { status = "OK" }));

// For Uptime Kuma (and anything else that only reads status codes): 200 when every
// node is Ready, 503 otherwise. Answers from the poller's snapshot. See ClusterHealth.
app.MapGet("/api/cluster/health", (HttpRequest request, SnapshotStore store, IOptions<PollingOptions> polling, TimeProvider time) =>
{
    // A person who opens this URL (the "Open Cluster" button in a Kuma/ntfy alert)
    // is better served by the Cluster page, which says which node and why. Browsers
    // ask for text/html; Kuma and curl don't, so they still get the status code.
    if (request.Headers.Accept.ToString().Contains("text/html", StringComparison.OrdinalIgnoreCase))
    {
        return Results.Redirect("/#/");
    }

    // Allow three missed rounds before calling the data stale.
    var maxAge = TimeSpan.FromSeconds(polling.Value.IntervalSeconds * 3 + polling.Value.TimeoutSeconds);
    var report = ClusterHealth.Evaluate(store.Get("cluster"), time.GetUtcNow(), maxAge);
    return Results.Json(report, statusCode: report.IsHealthy ? StatusCodes.Status200OK : StatusCodes.Status503ServiceUnavailable);
});

// Everything the dashboard knows, in one GET: the same thing the live connection
// pushes. Handy for debugging (open it in a browser) and as a fallback.
app.MapGet("/api/snapshot", (SnapshotStore store) => Results.Ok(store.All()));

// The live connection (SignalR over WebSockets). Under /api/ so the Vite dev proxy
// and the Ingress already route it; see vite.config.ts for the WebSocket flag.
app.MapHub<DashboardHub>("/api/live");

app.MapAuthEndpoints();
app.MapHomeCommands();
app.MapMediaEndpoints();
app.MapSunLights();
app.MapMusicAssistant();
app.MapPiHoleCommands();

// Upcoming and live games for the Sports page: GET /api/sports/games?leagues=nfl,nba
// and every team in those leagues for its Team codes page: GET /api/sports/teams?leagues=...
// Read-only public data, so no sign-in, like the rest of the viewing endpoints.
app.MapGet("/api/sports/games", (string? leagues, SportsConnector sports, CancellationToken ct) =>
    SportsRequest(leagues, ct, list => sports.GetGamesAsync(list, ct)));
app.MapGet("/api/sports/teams", (string? leagues, SportsConnector sports, CancellationToken ct) =>
    SportsRequest(leagues, ct, list => sports.GetTeamsAsync(list, ct)));
app.MapGet("/api/cluster/nodes", async (ClusterConnector cluster, ILogger<Program> logger, CancellationToken ct) =>
{
    IReadOnlyList<NodeSummary> nodeSummaries;
    try
    {
        nodeSummaries = await cluster.GetNodesAsync(ct);
    }
    catch (OperationCanceledException) when (ct.IsCancellationRequested)
    {
        // The browser went away mid-request (page refresh, tab closed, fetch aborted).
        // Nobody is waiting for an answer, so this isn't an error: stop quietly.
        // The `when` filter matters: a timeout also throws OperationCanceledException,
        // but without `ct` being cancelled, and that one *should* stay an error.
        return Results.Empty;
    }
    catch (HttpRequestException ex)
    {
        logger.LogError(ex, "Error retrieving node summaries");
        
        return Results.Problem(
            detail: "An error occurred while retrieving node summaries.",
            statusCode: StatusCodes.Status502BadGateway,
            title: "Node Cluster Unreachable"
        );
    }
    catch (HttpOperationException ex)
    {
        // The cluster answered but refused. The specific reason goes to the log for the owner.
        // The browser still gets a 502: its own request was fine, and a 401 would wrongly
        // tell it that *it* needs to log in.
        var reason = ex.Response.StatusCode switch
        {
            HttpStatusCode.Unauthorized => "Kubernetes rejected our credentials (401). Check the kubeconfig or ServiceAccount token.",
            HttpStatusCode.Forbidden => "Kubernetes denied access (403). Check that RBAC allows listing nodes.",
            _ => $"Kubernetes returned HTTP {(int)ex.Response.StatusCode}."
        };
        logger.LogError(ex, "Error retrieving node summaries: {Reason}", reason);
        return Results.Problem(
            detail: "There was an error reaching the node cluster.",
            statusCode: StatusCodes.Status502BadGateway,
            title: "Node Cluster Unreachable"
        );
    }
    return Results.Ok(nodeSummaries);
});

app.Run();

// "nfl,nba" -> those leagues, or a 400 naming any key the API doesn't know.
static async Task<IResult> SportsRequest<T>(string? leagues, CancellationToken ct, Func<IReadOnlyList<SportsLeague>, Task<T>> fetch)
{
    var keys = (leagues ?? "")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .ToList();
    var unknown = keys.Where(k => SportsConnector.Find(k) is null).ToList();
    if (unknown.Count > 0)
    {
        return Results.Problem(
            detail: $"Unknown league: {string.Join(", ", unknown)}. Use any of: {string.Join(", ", SportsConnector.Leagues.Select(l => l.Key))}.",
            statusCode: StatusCodes.Status400BadRequest,
            title: "Unknown league");
    }

    try
    {
        return Results.Ok(await fetch(keys.Select(k => SportsConnector.Find(k)!).ToList()));
    }
    catch (OperationCanceledException) when (ct.IsCancellationRequested)
    {
        return Results.Empty; // the browser went away
    }
}

// "http://192.168.50.111" -> "http://192.168.50.111/". The trailing slash matters:
// without it, a relative path like "api/auth" would replace the last segment of
// a base URL that has a path. Unconfigured sources get no base address; the poller
// skips them anyway.
static Uri? BaseAddress(string? url) =>
    string.IsNullOrWhiteSpace(url) ? null : new Uri(url.TrimEnd('/') + "/");
