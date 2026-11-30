using System.Net;
using System.Text.Json.Nodes;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace api.Tests;

// The Pi-hole extras (history, "just blocked", top lists, allow/deny lists) and the
// write commands (pause, allow/deny, update blocklists). Response shapes are trimmed
// from a real Pi-hole v6.
public class PiHoleExtrasTests
{
    private const string Summary = """
        { "queries": { "total": 12000, "blocked": 1500, "percent_blocked": 12.5 }, "clients": { "active": 14 },
          "gravity": { "domains_being_blocked": 180000, "last_update": 1764460800 } }
        """;
    private const string Login = """{ "session": { "valid": true, "sid": "sid-1", "validity": 1800 } }""";
    private const string History = """
        { "history": [
            { "timestamp": 1795988100, "total": 1093, "cached": 699, "blocked": 251, "forwarded": 138 },
            { "timestamp": 1795988700, "total": 127, "cached": 92, "blocked": 23, "forwarded": 10 } ] }
        """;
    private const string Queries = """
        { "queries": [
            { "id": 5, "time": 1796074293.5, "status": "GRAVITY", "domain": "ads.example.com", "client": { "ip": "192.168.50.21", "name": null } },
            { "id": 4, "time": 1796074290.0, "status": "FORWARDED", "domain": "example.com", "client": { "ip": "192.168.50.21", "name": null } },
            { "id": 3, "time": 1796074280.0, "status": "GRAVITY", "domain": "ads.example.com", "client": { "ip": "192.168.50.9", "name": "" } },
            { "id": 2, "time": 1796074270.0, "status": "DENYLIST", "domain": "tracker.test", "client": { "ip": "192.168.50.9", "name": "tv.lan" } },
            { "id": 1, "time": 1796074260.0, "status": "CACHE", "domain": "github.com", "client": { "ip": "192.168.50.9", "name": "tv.lan" } } ] }
        """;
    private const string TopDomains = """{ "domains": [ { "domain": "firebaselogging-pa.googleapis.com", "count": 5644 } ] }""";
    private const string TopClients = """{ "clients": [ { "name": "", "ip": "192.168.50.198", "count": 22448 }, { "name": "pc.lan", "ip": "192.168.50.21", "count": 10 } ] }""";
    private const string AllowList = """
        { "domains": [
            { "domain": "old.example.com", "comment": null, "enabled": true, "date_added": 1700000000 },
            { "domain": "off.example.com", "comment": "", "enabled": false, "date_added": 1700000100 },
            { "domain": "new.example.com", "comment": "Added from the Homelab dashboard", "enabled": true, "date_added": 1790000000 } ] }
        """;

    private readonly FakeTimeProvider time = new(new DateTimeOffset(2026, 11, 30, 14, 0, 0, TimeSpan.Zero));

    private PiHoleConnector Connector(FakeHttp http) =>
        new(http.Factory("http://pihole.test/"),
            Options.Create(new PiHoleOptions { BaseUrl = "http://pihole.test", Password = "app-pass" }), time);

    private static HttpResponseMessage Ok(HttpRequestMessage request) => request.RequestUri!.AbsolutePath switch
    {
        "/api/auth" => FakeHttp.Json(Login),
        "/api/stats/summary" => FakeHttp.Json(Summary),
        "/api/dns/blocking" when request.Method == HttpMethod.Get => FakeHttp.Json("""{ "blocking": "disabled", "timer": 240.5 }"""),
        "/api/dns/blocking" => FakeHttp.Json("""{ "blocking": "disabled", "timer": 300 }"""),
        "/api/queries" => FakeHttp.Json(Queries),
        "/api/history" => FakeHttp.Json(History),
        "/api/stats/top_domains" => FakeHttp.Json(TopDomains),
        "/api/stats/top_clients" => FakeHttp.Json(TopClients),
        "/api/domains/allow/exact" when request.Method == HttpMethod.Get => FakeHttp.Json(AllowList),
        "/api/domains/deny/exact" when request.Method == HttpMethod.Get => FakeHttp.Json("""{ "domains": [] }"""),
        "/api/domains/allow/exact" or "/api/domains/deny/exact" =>
            FakeHttp.Json("""{ "processed": { "errors": [], "success": [ { "item": "x" } ] } }""", HttpStatusCode.Created),
        _ => FakeHttp.Status(HttpStatusCode.NotFound),
    };

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public void ParseRecentBlocked_KeepsBlockedOnes_NewestFirst_OncePerDomain()
    {
        var recent = PiHoleConnector.ParseRecentBlocked(JsonNode.Parse(Queries)!);

        Assert.Equal(["ads.example.com", "tracker.test"], recent.Select(q => q.Domain));
        Assert.Equal("192.168.50.21", recent[0].Client); // no name: the IP
        Assert.Equal("tv.lan", recent[1].Client);
        Assert.Equal(DateTimeOffset.FromUnixTimeMilliseconds(1796074293500), recent[0].Time);
    }

    [Fact]
    public void ParseHistory_ReadsTotalAndBlockedPerBucket()
    {
        var history = PiHoleConnector.ParseHistory(JsonNode.Parse(History)!);

        Assert.Equal(2, history.Count);
        Assert.Equal(new PiHoleBucket(DateTimeOffset.FromUnixTimeSeconds(1795988100), 1093, 251), history[0]);
    }

    [Fact]
    public void ParseCounts_PrefersANameOverTheIp()
    {
        var clients = PiHoleConnector.ParseCounts(JsonNode.Parse(TopClients)!, "clients", "ip");

        Assert.Equal([new PiHoleCount("192.168.50.198", 22448), new PiHoleCount("pc.lan", 10)], clients);
    }

    [Fact]
    public void ParseListed_SkipsDisabled_NewestFirst()
    {
        var allowed = PiHoleConnector.ParseListed(JsonNode.Parse(AllowList)!);

        Assert.Equal(["new.example.com", "old.example.com"], allowed.Select(d => d.Domain));
        Assert.Null(allowed[1].Comment);
    }

    [Fact]
    public async Task Fetch_IncludesTheExtrasAndThePauseTimer()
    {
        var result = (PiHoleSummary)await Connector(new FakeHttp(Ok)).FetchAsync(Ct);

        Assert.False(result.BlockingEnabled);
        Assert.Equal(240.5, result.BlockingTimerSeconds);
        Assert.Equal(2, result.History.Count);
        Assert.Equal(2, result.RecentBlocked.Count);
        Assert.Single(result.TopBlocked);
        Assert.Equal(2, result.TopClients.Count);
        Assert.Equal(2, result.Allowed.Count);
        Assert.Empty(result.Denied);
    }

    [Fact]
    public async Task Fetch_ReadsTheExtrasOncePerInterval()
    {
        var http = new FakeHttp(Ok);
        var pihole = Connector(http);

        await pihole.FetchAsync(Ct);
        time.Advance(TimeSpan.FromSeconds(10));
        await pihole.FetchAsync(Ct);
        time.Advance(TimeSpan.FromSeconds(60));
        await pihole.FetchAsync(Ct);

        // Three polls: the feed every time, the history only on the first and third.
        Assert.Equal(3, http.Requests.Count(r => r.Path == "/api/queries"));
        Assert.Equal(2, http.Requests.Count(r => r.Path == "/api/history"));
    }

    [Fact]
    public async Task Fetch_ExtrasFailing_StillShowsTheHeadlineNumbers()
    {
        var http = new FakeHttp(request => request.RequestUri!.AbsolutePath is "/api/history" or "/api/queries"
            ? FakeHttp.Status(HttpStatusCode.InternalServerError)
            : Ok(request));

        var result = (PiHoleSummary)await Connector(http).FetchAsync(Ct);

        Assert.Equal(12000, result.QueriesTotal);
        Assert.Empty(result.History);
        Assert.Empty(result.RecentBlocked);
        Assert.Single(result.TopBlocked); // the parts that worked are still there
    }

    [Fact]
    public async Task SetBlocking_Pause_SendsOffWithATimer()
    {
        var http = new FakeHttp(Ok);

        await Connector(http).SetBlockingAsync(false, 300, Ct);

        var sent = http.Requests.Single(r => r.Method == HttpMethod.Post && r.Path == "/api/dns/blocking");
        Assert.Equal("""{"blocking":false,"timer":300}""", sent.Body);
        Assert.Equal("sid-1", sent.Request.Headers.GetValues("X-FTL-SID").Single());
    }

    [Fact]
    public async Task SetBlocking_Resume_SendsOnWithNoTimer()
    {
        var http = new FakeHttp(Ok);

        await Connector(http).SetBlockingAsync(true, 300, Ct);

        Assert.Equal("""{"blocking":true,"timer":null}""",
            http.Requests.Single(r => r.Method == HttpMethod.Post && r.Path == "/api/dns/blocking").Body);
    }

    [Fact]
    public async Task AddDomain_PostsToTheList_AndRefreshesTheListsNextPoll()
    {
        var http = new FakeHttp(Ok);
        var pihole = Connector(http);
        await pihole.FetchAsync(Ct);

        await pihole.AddDomainAsync(DomainList.Allow, "ads.example.com", Ct);
        await pihole.FetchAsync(Ct); // no time has passed, but the lists changed

        var sent = http.Requests.Single(r => r.Method == HttpMethod.Post && r.Path == "/api/domains/allow/exact");
        Assert.Contains("\"domain\":\"ads.example.com\"", sent.Body);
        Assert.Equal(2, http.Requests.Count(r => r.Method == HttpMethod.Get && r.Path == "/api/domains/allow/exact"));
    }

    [Fact]
    public async Task AddDomain_AlreadyListed_IsFine()
    {
        var http = new FakeHttp(_ => FakeHttp.Json(
            """{ "processed": { "errors": [ { "item": "a.com", "error": "UNIQUE constraint failed: domainlist.domain, domainlist.type" } ] } }""",
            HttpStatusCode.Created));
        var pihole = new PiHoleConnector(http.Factory("http://pihole.test/"),
            Options.Create(new PiHoleOptions { BaseUrl = "http://pihole.test" }), time);

        await pihole.AddDomainAsync(DomainList.Deny, "a.com", Ct); // doesn't throw
    }

    [Fact]
    public async Task AddDomain_OtherError_SaysWhy()
    {
        var http = new FakeHttp(_ => FakeHttp.Json(
            """{ "processed": { "errors": [ { "item": "a.com", "error": "Invalid domain" } ] } }""", HttpStatusCode.Created));
        var pihole = new PiHoleConnector(http.Factory("http://pihole.test/"),
            Options.Create(new PiHoleOptions { BaseUrl = "http://pihole.test" }), time);

        var error = await Assert.ThrowsAsync<SourceException>(() => pihole.AddDomainAsync(DomainList.Allow, "a.com", Ct));
        Assert.Contains("Invalid domain", error.Message);
    }

    [Fact]
    public async Task RemoveDomain_DeletesIt_AndNotListedIsFine()
    {
        var http = new FakeHttp(request => request.Method == HttpMethod.Delete ? FakeHttp.Status(HttpStatusCode.NotFound) : Ok(request));

        await Connector(http).RemoveDomainAsync(DomainList.Allow, "ads.example.com", Ct);

        Assert.Single(http.Requests, r => r.Method == HttpMethod.Delete && r.Path == "/api/domains/allow/exact/ads.example.com");
    }

    [Fact]
    public async Task Write_Forbidden_ExplainsTheAppPasswordLimit()
    {
        var http = new FakeHttp(request => request.Method == HttpMethod.Post && request.RequestUri!.AbsolutePath == "/api/dns/blocking"
            ? FakeHttp.Status(HttpStatusCode.Forbidden)
            : Ok(request));

        var error = await Assert.ThrowsAsync<SourceException>(() => Connector(http).SetBlockingAsync(false, null, Ct));

        Assert.Contains("403", error.Message);
    }

    [Fact]
    public async Task GravityUpdate_RunsInTheBackground_AndReportsHowItWent()
    {
        var release = new TaskCompletionSource();
        var finished = new TaskCompletionSource();
        var http = new FakeHttp(request =>
        {
            if (request.RequestUri!.AbsolutePath != "/api/action/gravity") return Ok(request);
            release.Task.Wait(TestContext.Current.CancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("  [i] Neutrino emissions detected...\n  \u001b[32m[✓]\u001b[0m Done.\n\n"),
            };
        });
        var pihole = Connector(http);

        Assert.True(pihole.StartGravityUpdate(() => { finished.SetResult(); return Task.CompletedTask; }));
        Assert.False(pihole.StartGravityUpdate(() => Task.CompletedTask)); // one at a time
        var during = (PiHoleSummary)await pihole.FetchAsync(Ct);
        Assert.True(during.GravityRun!.Running);

        release.SetResult();
        await finished.Task.WaitAsync(TimeSpan.FromSeconds(10), Ct);

        var after = (PiHoleSummary)await pihole.FetchAsync(Ct);
        Assert.False(after.GravityRun!.Running);
        Assert.True(after.GravityRun.Succeeded);
        Assert.Equal("Done.", after.GravityRun.Message);
    }

    [Theory]
    [InlineData("Ads.Example.com.", "ads.example.com")]
    [InlineData("  tracker.test ", "tracker.test")]
    [InlineData("_dmarc.example.com", "_dmarc.example.com")]
    [InlineData("localhost", "localhost")]
    [InlineData("", null)]
    [InlineData("https://example.com/path", null)]
    [InlineData("bad..example.com", null)]
    [InlineData("-bad.example.com", null)]
    [InlineData("*.example.com", null)]
    public void NormalizeDomain_AcceptsOnlyDnsNames(string input, string? expected) =>
        Assert.Equal(expected, PiHoleConnector.NormalizeDomain(input));
}
