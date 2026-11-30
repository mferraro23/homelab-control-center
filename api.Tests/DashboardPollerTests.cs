using api.Sources;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace api.Tests;

public class DashboardPollerTests
{
    private readonly SnapshotStore store = new();
    private readonly FakeTimeProvider time = new(new DateTimeOffset(2026, 11, 30, 14, 0, 0, TimeSpan.Zero));

    private class FakeSource(string key, Func<object> fetch, bool configured = true) : IDataSource
    {
        public string Key => key;
        public string DisplayName => key;
        public bool IsConfigured => configured;
        public int Calls { get; private set; }

        public Task<object> FetchAsync(CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(fetch());
        }
    }

    private DashboardPoller Poller(params IDataSource[] sources)
    {
        // A real hub context with nobody connected: SendAsync goes nowhere, which is fine here.
        var services = new ServiceCollection().AddLogging().AddSignalR().Services.BuildServiceProvider();
        foreach (var source in sources)
        {
            store.Set(source.Key, source.IsConfigured ? SourceState.Pending : SourceState.NotConfigured);
        }
        return new DashboardPoller(sources, store, services.GetRequiredService<IHubContext<DashboardHub>>(),
            Options.Create(new PollingOptions()), time, NullLogger<DashboardPoller>.Instance);
    }

    [Fact]
    public async Task Success_StoresDataAndTime()
    {
        var poller = Poller(new FakeSource("pihole", () => "data"));

        await poller.PollOnceAsync(TestContext.Current.CancellationToken);

        var state = store.Get("pihole")!;
        Assert.Equal("data", state.Data);
        Assert.Null(state.Error);
        Assert.Equal(time.GetUtcNow(), state.UpdatedAt);
    }

    [Fact]
    public async Task Failure_KeepsTheLastGoodData_AndRecordsWhy()
    {
        var fail = false;
        var source = new FakeSource("pihole", () => fail ? throw new SourceException("Pi-hole is sulking") : "good");
        var poller = Poller(source);
        await poller.PollOnceAsync(TestContext.Current.CancellationToken);
        var firstUpdate = time.GetUtcNow();

        fail = true;
        time.Advance(TimeSpan.FromSeconds(10));
        await poller.PollOnceAsync(TestContext.Current.CancellationToken);

        var state = store.Get("pihole")!;
        Assert.Equal("good", state.Data); // still there, so the UI can show it as stale
        Assert.Equal("Pi-hole is sulking", state.Error);
        Assert.Equal(firstUpdate, state.UpdatedAt);
        Assert.Equal(time.GetUtcNow(), state.CheckedAt);
    }

    [Fact]
    public async Task UnconfiguredSource_IsNeverCalled()
    {
        var source = new FakeSource("home", () => "data", configured: false);

        await Poller(source).PollOnceAsync(TestContext.Current.CancellationToken);

        Assert.Equal(0, source.Calls);
        Assert.False(store.Get("home")!.Configured);
    }

    [Fact]
    public async Task OneFailingSource_DoesNotStopTheOthers()
    {
        var poller = Poller(
            new FakeSource("pihole", () => throw new HttpRequestException("Connection refused")),
            new FakeSource("uptime", () => "fine"));

        await poller.PollOnceAsync(TestContext.Current.CancellationToken);

        Assert.Equal("Couldn't reach pihole: Connection refused", store.Get("pihole")!.Error);
        Assert.Equal("fine", store.Get("uptime")!.Data);
    }
}

public class SourceErrorsTests
{
    [Fact]
    public void UntrustedCertificate_PointsAtTheFix()
    {
        var ex = new HttpRequestException("The SSL connection could not be established",
            new System.Security.Authentication.AuthenticationException("UntrustedRoot"));

        var message = SourceErrors.Describe("Pi-hole", ex, timedOut: false, timeoutSeconds: 8);

        Assert.Contains("CaCertificatePath", message);
    }

    [Fact]
    public void Timeout_SaysHowLongWeWaited()
    {
        var message = SourceErrors.Describe("Pi-hole", new TaskCanceledException(), timedOut: true, timeoutSeconds: 8);

        Assert.Equal("Pi-hole didn't answer within 8 s.", message);
    }
}
