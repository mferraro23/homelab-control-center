using System.Net;
using System.Net.Http.Json;
using api.Connectors;
using api.Sources;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;

namespace api.Tests;

public class ClusterHealthTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 30, 14, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan MaxAge = TimeSpan.FromSeconds(38);

    public static NodeSummary Node(string name, string status = "Ready", string? message = null) =>
        new(name, status, 4, null, 4_000_000_000, null, message, null, []);

    private static SourceState Fresh(params NodeSummary[] nodes) => new(true, nodes, null, Now.AddSeconds(-5), Now);

    [Fact]
    public void AllReady_IsHealthy()
    {
        var report = ClusterHealth.Evaluate(Fresh(Node("rp1"), Node("rp2")), Now, MaxAge);

        Assert.True(report.IsHealthy);
        Assert.Equal("All 2 nodes Ready.", report.Detail);
    }

    [Fact]
    public void OneNodeNotReporting_IsUnhealthy_AndNamesIt()
    {
        // The rp3 incident: the Pi answered pings, but Kubernetes knew it was gone.
        var report = ClusterHealth.Evaluate(
            Fresh(Node("rp1"), Node("rp3", "Unknown", "Kubelet stopped posting node status.")), Now, MaxAge);

        Assert.Equal("Unhealthy", report.Status);
        Assert.Equal(["rp3"], report.UnhealthyNodes);
        Assert.Contains("rp3 Unknown: Kubelet stopped posting node status.", report.Detail);
    }

    [Fact]
    public void OldData_IsStale_EvenIfItSaysAllReady()
    {
        var state = new SourceState(true, new[] { Node("rp1") }, "Kubernetes didn't answer within 8 s.", Now.AddMinutes(-5), Now);

        var report = ClusterHealth.Evaluate(state, Now, MaxAge);

        Assert.Equal("Stale", report.Status);
        Assert.Contains("didn't answer", report.Detail);
    }

    [Fact]
    public void NeverReached_IsUnreachable()
    {
        var report = ClusterHealth.Evaluate(SourceState.Pending with { Error = "Couldn't reach Kubernetes" }, Now, MaxAge);

        Assert.Equal("Unreachable", report.Status);
    }

    [Fact]
    public void NoDataYet_IsUnknown()
    {
        Assert.Equal("Unknown", ClusterHealth.Evaluate(null, Now, MaxAge).Status);
        Assert.Equal("Unknown", ClusterHealth.Evaluate(SourceState.Pending, Now, MaxAge).Status);
    }
}

// The HTTP side: what Uptime Kuma and the browser actually see.
public class ClusterHealthEndpointTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private record Report(string Status, string Detail, string[] UnhealthyNodes);

    [Fact]
    public async Task HealthyCluster_Returns200()
    {
        var store = factory.Services.GetRequiredService<SnapshotStore>();
        store.Set("cluster", new SourceState(true, new[] { ClusterHealthTests.Node("rp1") }, null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));

        var response = await factory.CreateClient().GetAsync("/api/cluster/health", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task UnhealthyCluster_Returns503_WithTheNodeNames()
    {
        var store = factory.Services.GetRequiredService<SnapshotStore>();
        store.Set("cluster", new SourceState(true,
            new[] { ClusterHealthTests.Node("rp1"), ClusterHealthTests.Node("rp3", "NotReady") },
            null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));

        var response = await factory.CreateClient().GetAsync("/api/cluster/health", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<Report>(TestContext.Current.CancellationToken);
        Assert.NotNull(body);
        Assert.Equal(["rp3"], body.UnhealthyNodes);
    }

    [Fact]
    public async Task Browser_IsSentToTheClusterPage()
    {
        var client = factory.CreateClient(new() { AllowAutoRedirect = false });
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/cluster/health");
        // What a phone's browser sends when you tap "Open Cluster" in the alert.
        request.Headers.Add("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");

        var response = await client.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal("/#/", response.Headers.Location?.OriginalString);
    }

    [Fact]
    public async Task Kuma_StillGetsTheStatusCode()
    {
        var client = factory.CreateClient(new() { AllowAutoRedirect = false });
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/cluster/health");
        // Uptime Kuma's HTTP monitor (axios) asks for JSON or text, never HTML.
        request.Headers.Add("Accept", "application/json, text/plain, */*");

        var response = await client.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.NotEqual(HttpStatusCode.Redirect, response.StatusCode);
    }

    [Fact]
    public async Task LiveConnection_SendsTheSnapshotOnConnect()
    {
        var ct = TestContext.Current.CancellationToken;
        factory.Services.GetRequiredService<SnapshotStore>().Set("pihole", SourceState.NotConfigured);
        var received = new TaskCompletionSource<string>();

        // TestServer has no real network, so connect through its handler with long polling
        // (WebSockets need a real socket). The browser uses WebSockets; the messages are the same.
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(factory.Server.BaseAddress, "/api/live"), options =>
            {
                options.HttpMessageHandlerFactory = _ => factory.Server.CreateHandler();
                options.Transports = Microsoft.AspNetCore.Http.Connections.HttpTransportType.LongPolling;
            })
            .Build();
        connection.On<System.Text.Json.JsonElement>("snapshot", snapshot => received.TrySetResult(snapshot.GetRawText()));

        await connection.StartAsync(ct);
        var json = await received.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        await connection.DisposeAsync();

        Assert.Contains("\"pihole\":{\"configured\":false", json);
    }
}
