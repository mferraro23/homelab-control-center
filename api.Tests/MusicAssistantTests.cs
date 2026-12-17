using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using api.Auth;
using api.Connectors;
using api.Sources;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace api.Tests;

// The API with a fake HA WebSocket that records what it was asked.
public class MusicAssistantFactory : ControlsFactory
{
    public FakeSocket Socket { get; } = new();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<HomeAssistantSocket>();
            services.AddSingleton<HomeAssistantSocket>(Socket);
        });
    }
}

public class FakeSocket() : HomeAssistantSocket(Options.Create(new HomeAssistantOptions()))
{
    public List<(string Endpoint, string Method, string? Data)> Calls { get; } = [];
    public Exception? Fail { get; set; }

    public override Task<JsonNode?> SupervisorAsync(string endpoint, string method, JsonObject? data, CancellationToken ct)
    {
        Calls.Add((endpoint, method, data?.ToJsonString()));
        return Fail is null ? Task.FromResult<JsonNode?>(null) : Task.FromException<JsonNode?>(Fail);
    }
}

public class MusicAssistantTests(MusicAssistantFactory factory) : IClassFixture<MusicAssistantFactory>
{
    // Trimmed from HA's /api/states.
    private const string States = """
        [
          { "entity_id": "update.music_assistant_update", "state": "on",
            "attributes": { "installed_version": "2.10.16", "latest_version": "2.11.0", "in_progress": false, "auto_update": true,
                            "entity_picture": "/api/hassio/addons/d5369777_music_assistant/icon" } },
          { "entity_id": "update.mosquitto_update", "state": "off",
            "attributes": { "installed_version": "6.5", "entity_picture": "/api/hassio/addons/core_mosquitto/icon" } },
          { "entity_id": "media_player.bedroom", "state": "idle", "attributes": { "friendly_name": "Bedroom" } },
          { "entity_id": "media_player.kitchen", "state": "unavailable", "attributes": { "friendly_name": "Kitchen" } },
          { "entity_id": "media_player.tv", "state": "off", "attributes": { "friendly_name": "TV" } }
        ]
        """;

    private static readonly Dictionary<string, HomeAssistantConnector.EntityMetadata> Metadata = new()
    {
        ["media_player.bedroom"] = new(null, "d1", "Bedroom", "music_assistant", null),
        ["media_player.kitchen"] = new(null, "d2", "Kitchen", "music_assistant", null),
        ["media_player.tv"] = new(null, "d3", "TV", "cast", null), // not Music Assistant's: not counted
    };

    private static HomeSummary Summary(string states = States) =>
        HomeAssistantConnector.Parse(JsonNode.Parse(states)!.AsArray(), ["media_player"], Metadata);

    [Fact]
    public void Parse_ReadsTheAddonFromItsUpdateEntity()
    {
        var ma = Summary().MusicAssistant;

        Assert.NotNull(ma);
        Assert.Equal("d5369777_music_assistant", ma.AddonSlug);
        Assert.Equal("2.10.16", ma.Version);
        Assert.Equal("2.11.0", ma.LatestVersion);
        Assert.False(ma.Updating);
        Assert.True(ma.AutoUpdate);
        Assert.Equal(2, ma.Players);
        Assert.Equal(1, ma.PlayersAvailable);
    }

    [Fact]
    public void Parse_NoAddon_IsNull() =>
        Assert.Null(Summary("""
            [ { "entity_id": "update.mosquitto_update", "state": "off",
                "attributes": { "entity_picture": "/api/hassio/addons/core_mosquitto/icon" } } ]
            """).MusicAssistant);

    [Theory]
    [InlineData("d5369777_music_assistant", true)]
    [InlineData("music_assistant", true)]
    [InlineData("core_mosquitto", false)]
    [InlineData("x/../music_assistant", false)]
    [InlineData("D5369777_music_assistant", false)]
    public void IsAddonSlug_OnlyMusicAssistant(string slug, bool expected) =>
        Assert.Equal(expected, HomeAssistantConnector.IsAddonSlug(slug));

    [Fact]
    public void AutoUpdateOverride_HoldsUntilHaCatchesUp()
    {
        var connector = factory.Services.GetRequiredService<HomeAssistantConnector>();
        var now = DateTimeOffset.UtcNow;
        connector.RememberAutoUpdate(false);

        // HA still says on: the snapshot shows what was set.
        Assert.False(connector.WithAutoUpdateOverride(Summary(), now).MusicAssistant!.AutoUpdate);
        // After 10 minutes, HA's value wins again.
        Assert.True(connector.WithAutoUpdateOverride(Summary(), now.AddMinutes(11)).MusicAssistant!.AutoUpdate);
        Assert.True(connector.WithAutoUpdateOverride(Summary(), now).MusicAssistant!.AutoUpdate); // and it's forgotten
    }

    [Fact]
    public async Task Restart_NotSignedIn_Is401()
    {
        var response = await factory.CreateClient().SendAsync(Post("restart"), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Restart_CallsAddonRestartWithTheSlugFromTheSnapshot()
    {
        Seed(Summary());
        var client = await SignedInClient();
        var before = factory.HomeAssistant.Requests.Count;

        var response = await client.SendAsync(Post("restart"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var call = Assert.Single(factory.HomeAssistant.Requests.Skip(before), r => r.Path.StartsWith("/api/services/"));
        Assert.Equal("/api/services/hassio/addon_restart", call.Path);
        Assert.Equal("""{"addon":"d5369777_music_assistant"}""", call.Body);
    }

    [Fact]
    public async Task Restart_NoAddon_Is404()
    {
        Seed(new HomeSummary([]));
        var client = await SignedInClient();

        var response = await client.SendAsync(Post("restart"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task AutoUpdate_SetsTheAddonOptionThroughTheSupervisor()
    {
        Seed(Summary());
        var client = await SignedInClient();
        factory.Socket.Calls.Clear();

        var response = await client.SendAsync(Post("auto-update", new { enabled = false }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var call = Assert.Single(factory.Socket.Calls);
        Assert.Equal("/addons/d5369777_music_assistant/options", call.Endpoint);
        Assert.Equal("post", call.Method);
        Assert.Equal("""{"auto_update":false}""", call.Data);
    }

    [Fact]
    public async Task AutoUpdate_HaRefuses_Is502WithTheReason()
    {
        Seed(Summary());
        var client = await SignedInClient();
        factory.Socket.Fail = new SourceException("Home Assistant refused: Unauthorized.");
        try
        {
            var response = await client.SendAsync(Post("auto-update", new { enabled = true }), TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
            Assert.Contains("refused", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        }
        finally
        {
            factory.Socket.Fail = null;
        }
    }

    [Theory]
    [InlineData("http://192.168.50.112", "ws://192.168.50.112/api/websocket")]
    [InlineData("https://ha.lan/", "wss://ha.lan/api/websocket")]
    [InlineData("http://192.168.50.112:8123", "ws://192.168.50.112:8123/api/websocket")]
    public void SocketUri_FollowsTheBaseUrl(string baseUrl, string expected) =>
        Assert.Equal(expected, HomeAssistantSocket.SocketUri(baseUrl).ToString());

    private void Seed(HomeSummary summary) =>
        factory.Services.GetRequiredService<SnapshotStore>().Set("home",
            new SourceState(true, summary, null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));

    private static HttpRequestMessage Post(string action, object? body = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/home/music-assistant/{action}");
        if (body is not null) request.Content = JsonContent.Create(body);
        request.Headers.Add(ControlsAuth.RequestHeader, "1");
        return request;
    }

    private async Task<HttpClient> SignedInClient()
    {
        var client = factory.CreateClient();
        var login = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { password = ControlsFactory.Password }),
        };
        login.Headers.Add(ControlsAuth.RequestHeader, "1");
        (await client.SendAsync(login, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        return client;
    }
}
