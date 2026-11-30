using System.Net;
using System.Text.Json.Nodes;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Tests;

public class UptimeKumaConnectorTests
{
    // Trimmed from Kuma's /api/status-page/home and /api/status-page/heartbeat/home.
    private const string Page = """
        {
          "config": { "slug": "home", "title": "Home" },
          "publicGroupList": [
            { "id": 1, "name": "Network", "monitorList": [ { "id": 1, "name": "Pi-hole" }, { "id": 2, "name": "Router" } ] },
            { "id": 2, "name": "Apps", "monitorList": [ { "id": 3, "name": "Homepage" } ] }
          ]
        }
        """;
    private const string Heartbeats = """
        {
          "heartbeatList": {
            "1": [
              { "status": 0, "time": "2026-11-30 13:59:00.000", "msg": "timeout", "ping": null },
              { "status": 1, "time": "2026-11-30 14:00:00.000", "msg": "", "ping": 12.4 }
            ],
            "2": [ { "status": 0, "time": "2026-11-30 14:00:05.000", "msg": "connect ECONNREFUSED", "ping": null } ]
          },
          "uptimeList": { "1_24": 0.998, "2_24": 0.5 }
        }
        """;

    [Fact]
    public void Parse_UsesTheNewestHeartbeatForEachMonitor()
    {
        var result = UptimeKumaConnector.Parse(JsonNode.Parse(Page)!, JsonNode.Parse(Heartbeats)!);

        Assert.Equal("Home", result.Title);
        Assert.Equal(["Pi-hole", "Router", "Homepage"], result.Monitors.Select(m => m.Name));

        var pihole = result.Monitors[0];
        Assert.Equal("up", pihole.Status); // the earlier "down" is history
        Assert.Equal("Network", pihole.Group);
        Assert.Equal(12, pihole.PingMs);
        Assert.Null(pihole.Message);
        Assert.Equal(0.998, pihole.Uptime24h);
        Assert.Equal(new DateTimeOffset(2026, 11, 30, 14, 0, 0, TimeSpan.Zero), pihole.CheckedAt); // read as UTC

        var router = result.Monitors[1];
        Assert.Equal("down", router.Status);
        Assert.Equal("connect ECONNREFUSED", router.Message);
    }

    [Fact]
    public void Parse_MonitorWithNoHeartbeatsYet_IsUnknown()
    {
        var result = UptimeKumaConnector.Parse(JsonNode.Parse(Page)!, JsonNode.Parse(Heartbeats)!);

        var homepage = result.Monitors.Single(m => m.Name == "Homepage");
        Assert.Equal("unknown", homepage.Status);
        Assert.Null(homepage.Uptime24h);
    }

    [Fact]
    public async Task Fetch_UnknownSlug_SaysWhichSettingToCheck()
    {
        var http = new FakeHttp(_ => FakeHttp.Json("""{ "msg": "Not Found" }""", HttpStatusCode.NotFound));
        var kuma = new UptimeKumaConnector(http.Factory("http://kuma.test/"),
            Options.Create(new UptimeKumaOptions { BaseUrl = "http://kuma.test", StatusPageSlug = "nope" }));

        var error = await Assert.ThrowsAsync<SourceException>(() => kuma.FetchAsync(TestContext.Current.CancellationToken));

        Assert.Contains("\"nope\"", error.Message);
    }

    [Fact]
    public async Task Fetch_CallsBothStatusPageEndpoints()
    {
        var http = new FakeHttp(request => FakeHttp.Json(
            request.RequestUri!.AbsolutePath.Contains("/heartbeat/") ? Heartbeats : Page));
        var kuma = new UptimeKumaConnector(http.Factory("http://kuma.test/"),
            Options.Create(new UptimeKumaOptions { BaseUrl = "http://kuma.test" }));

        var result = (UptimeSummary)await kuma.FetchAsync(TestContext.Current.CancellationToken);

        Assert.Equal(["/api/status-page/home", "/api/status-page/heartbeat/home"], http.Requests.Select(r => r.Path));
        Assert.Equal(3, result.Monitors.Count);
    }
}

public class UptimeKumaRecentBeatsTests
{
    [Fact]
    public void Parse_KeepsTheLast30Heartbeats_OldestFirst()
    {
        var beats = string.Join(",", Enumerable.Range(1, 40).Select(i =>
            $$"""{ "status": {{(i == 39 ? 0 : 1)}}, "time": "2026-11-30 14:00:{{i % 60:00}}.000", "msg": "", "ping": {{(i == 39 ? "null" : i + ".4")}} }"""));
        var page = """{ "publicGroupList": [ { "name": "Net", "monitorList": [ { "id": 1, "name": "Router" } ] } ] }""";
        var heartbeats = $$"""{ "heartbeatList": { "1": [ {{beats}} ] }, "uptimeList": {} }""";

        var monitor = UptimeKumaConnector.Parse(JsonNode.Parse(page)!, JsonNode.Parse(heartbeats)!).Monitors.Single();

        Assert.Equal(30, monitor.Recent.Count);
        Assert.Equal(new UptimeBeat("up", 11), monitor.Recent[0]);
        Assert.Equal(new UptimeBeat("down", null), monitor.Recent[^2]);
        Assert.Equal(40, monitor.PingMs);
    }
}
