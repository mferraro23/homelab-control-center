using System.Net;
using System.Text.Json.Nodes;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Tests;

public class PiHoleConnectorTests
{
    // Trimmed from a real Pi-hole v6 /api/stats/summary response.
    private const string Summary = """
        {
          "queries": { "total": 12000, "blocked": 1500, "percent_blocked": 12.5, "unique_domains": 900 },
          "clients": { "active": 14, "total": 20 },
          "gravity": { "domains_being_blocked": 180000, "last_update": 1764460800 },
          "took": 0.003
        }
        """;
    private const string Blocking = """{ "blocking": "enabled", "timer": null }""";
    private const string Login = """{ "session": { "valid": true, "sid": "sid-1", "validity": 1800 } }""";

    private static PiHoleConnector Connector(FakeHttp http, string? password = "app-pass") =>
        new(http.Factory("http://pihole.test/"),
            Options.Create(new PiHoleOptions { BaseUrl = "http://pihole.test", Password = password }));

    private static HttpResponseMessage Ok(HttpRequestMessage request) => request.RequestUri!.AbsolutePath switch
    {
        "/api/auth" => FakeHttp.Json(Login),
        "/api/stats/summary" => FakeHttp.Json(Summary),
        "/api/dns/blocking" => FakeHttp.Json(Blocking),
        _ => FakeHttp.Status(HttpStatusCode.NotFound),
    };

    [Fact]
    public void Parse_ReadsTheNumbersTheDashboardShows()
    {
        var result = PiHoleConnector.Parse(JsonNode.Parse(Summary)!, JsonNode.Parse(Blocking)!);

        Assert.True(result.BlockingEnabled);
        Assert.Equal(12000, result.QueriesTotal);
        Assert.Equal(1500, result.QueriesBlocked);
        Assert.Equal(12.5, result.PercentBlocked);
        Assert.Equal(14, result.ActiveClients);
        Assert.Equal(180000, result.DomainsOnBlocklist);
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1764460800), result.GravityUpdatedAt);
    }

    [Theory]
    [InlineData("disabled")]
    [InlineData("failed")]
    public void Parse_AnythingButEnabled_IsNotBlocking(string blocking)
    {
        var result = PiHoleConnector.Parse(JsonNode.Parse(Summary)!, JsonNode.Parse($$"""{ "blocking": "{{blocking}}" }""")!);

        Assert.False(result.BlockingEnabled);
    }

    [Fact]
    public async Task Fetch_LogsInOnce_AndReusesTheSession()
    {
        var http = new FakeHttp(Ok);
        var pihole = Connector(http);

        await pihole.FetchAsync(TestContext.Current.CancellationToken);
        await pihole.FetchAsync(TestContext.Current.CancellationToken);

        // One login for two polls (four data requests): sessions are scarce on Pi-hole.
        Assert.Single(http.Requests, r => r.Path == "/api/auth");
        Assert.Contains("app-pass", http.Requests.Single(r => r.Path == "/api/auth").Body);
        Assert.All(http.Requests.Where(r => r.Path != "/api/auth"),
            r => Assert.Equal("sid-1", r.Request.Headers.GetValues("X-FTL-SID").Single()));
    }

    [Fact]
    public async Task Fetch_SessionExpired_LogsInAgainAndRetries()
    {
        var summaryCalls = 0;
        var http = new FakeHttp(request =>
            // The first summary request gets a 401, as if Pi-hole had restarted.
            request.RequestUri!.AbsolutePath == "/api/stats/summary" && summaryCalls++ == 0
                ? FakeHttp.Status(HttpStatusCode.Unauthorized)
                : Ok(request));

        var result = (PiHoleSummary)await Connector(http).FetchAsync(TestContext.Current.CancellationToken);

        Assert.Equal(12000, result.QueriesTotal);
        Assert.Equal(2, http.Requests.Count(r => r.Path == "/api/auth"));
    }

    [Fact]
    public async Task Fetch_WrongPassword_SaysSo()
    {
        var http = new FakeHttp(request => request.RequestUri!.AbsolutePath == "/api/auth"
            ? FakeHttp.Json("""{ "session": { "valid": false } }""", HttpStatusCode.Unauthorized)
            : Ok(request));

        var error = await Assert.ThrowsAsync<SourceException>(() => Connector(http).FetchAsync(TestContext.Current.CancellationToken));

        Assert.Contains("app password", error.Message);
    }

    [Fact]
    public async Task Fetch_NoPassword_SkipsLogin()
    {
        var http = new FakeHttp(Ok);

        await Connector(http, password: null).FetchAsync(TestContext.Current.CancellationToken);

        Assert.DoesNotContain(http.Requests, r => r.Path == "/api/auth");
    }

    [Fact]
    public void IsConfigured_OnlyWithAnAddress()
    {
        var http = new FakeHttp(Ok);
        Assert.False(new PiHoleConnector(http.Factory("http://x/"), Options.Create(new PiHoleOptions())).IsConfigured);
        Assert.True(Connector(http).IsConfigured);
    }
}
