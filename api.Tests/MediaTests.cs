using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using api.Auth;
using api.Connectors;
using Microsoft.Extensions.Options;

namespace api.Tests;

public class MediaStateTests
{
    // Trimmed from a Music Assistant player while playing.
    private const string Playing = """
        {
          "media_title": "Song", "media_artist": "Band", "media_album_name": "Album",
          "entity_picture": "/api/media_player_proxy/media_player.kitchen?token=SECRET&cache=abc",
          "volume_level": 0.35, "is_volume_muted": false,
          "media_duration": 215.0, "media_position": 42.5,
          "media_position_updated_at": "2026-11-30T19:00:00+00:00"
        }
        """;

    [Fact]
    public void ToMedia_ReadsWhatsPlaying()
    {
        var media = HomeAssistantConnector.ToMedia(JsonNode.Parse(Playing)!.AsObject());

        Assert.Equal(("Song", "Band", "Album"), (media.Title, media.Artist, media.Album));
        Assert.Equal(35, media.Volume);
        Assert.Equal(215.0, media.DurationSeconds);
        Assert.Equal(42.5, media.PositionSeconds);
        Assert.NotNull(media.ArtworkKey);
    }

    [Fact]
    public void ToMedia_NeverExposesHAsPictureUrl()
    {
        // entity_picture carries an HA access token; only a fingerprint of it may reach browsers.
        var media = HomeAssistantConnector.ToMedia(JsonNode.Parse(Playing)!.AsObject());

        Assert.DoesNotContain("SECRET", System.Text.Json.JsonSerializer.Serialize(media));
        Assert.Equal(12, media.ArtworkKey!.Length);
    }

    [Theory]
    [InlineData("next", null, true)]
    [InlineData("previous", null, true)]
    [InlineData("play_pause", null, true)]
    [InlineData("volume", 40, true)]
    [InlineData("volume", null, false)]
    [InlineData("volume", 101, false)]
    [InlineData("shutdown", null, false)]
    public void ValidateMedia(string action, int? volume, bool ok)
    {
        Assert.Equal(ok, HomeAssistantConnector.ValidateMedia(new MediaCommand(action, volume)) is null);
    }

    private static HomeAssistantConnector Connector(FakeHttp http) =>
        new(http.Factory("http://ha.test/"), Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test", Token = "t" }));

    private static string States(string picture) => $$"""
        [{ "entity_id": "media_player.kitchen", "state": "playing", "attributes": { "entity_picture": "{{picture}}" } }]
        """;

    [Fact]
    public async Task Artwork_IsFetchedFromHA_WithTheToken()
    {
        var http = new FakeHttp(request => request.RequestUri!.AbsolutePath switch
        {
            "/api/states" => FakeHttp.Json(States("/api/media_player_proxy/media_player.kitchen?token=x")),
            "/api/media_player_proxy/media_player.kitchen" => new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent([1, 2, 3]) { Headers = { ContentType = new("image/png") } },
            },
            _ => FakeHttp.Json("[]"),
        });
        var ha = Connector(http);
        await ha.FetchAsync(TestContext.Current.CancellationToken);

        var art = await ha.GetArtworkAsync("media_player.kitchen", TestContext.Current.CancellationToken);

        Assert.Equal("image/png", art?.ContentType);
        Assert.Equal([1, 2, 3], art?.Bytes);
        Assert.Equal("t", http.Requests.Last().Request.Headers.Authorization?.Parameter);
    }

    [Theory]
    [InlineData("https://evil.example/x.png")] // absolute URLs are never fetched
    [InlineData("//evil.example/x.png")]
    public async Task Artwork_FromElsewhere_IsNeverFetched(string picture)
    {
        var http = new FakeHttp(request => FakeHttp.Json(request.RequestUri!.AbsolutePath == "/api/states" ? States(picture) : "[]"));
        var ha = Connector(http);
        await ha.FetchAsync(TestContext.Current.CancellationToken);

        Assert.Null(await ha.GetArtworkAsync("media_player.kitchen", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Artwork_ThatIsntAnImage_IsNotPassedOn()
    {
        var http = new FakeHttp(request => request.RequestUri!.AbsolutePath == "/api/states"
            ? FakeHttp.Json(States("/api/media_player_proxy/media_player.kitchen"))
            : new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>", Encoding.UTF8, "text/html") });
        var ha = Connector(http);
        await ha.FetchAsync(TestContext.Current.CancellationToken);

        Assert.Null(await ha.GetArtworkAsync("media_player.kitchen", TestContext.Current.CancellationToken));
    }
}

public class OpenUrlTests
{
    private static HomeAssistantConnector Connector(FakeHttp http) =>
        new(http.Factory("http://ha.test/"), Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test", Token = "t" }));

    [Theory]
    [InlineData("https://example.tv/watch/pl/2026-12-06/eve-ful", null, true)]
    [InlineData("http://example.tv/a?b=1&c=2#x", "org.mozilla.tv.firefox", true)]
    [InlineData("ftp://example.tv/x", null, false)]
    [InlineData("javascript:alert(1)", null, false)]
    [InlineData("https://example.tv/x' ; rm -rf /", null, false)] // quote would end the quoting
    [InlineData("https://example.tv/$(reboot)", null, false)]
    [InlineData("https://example.tv/a b", null, false)]
    [InlineData("https://example.tv/x", "com.amazon.cloud9; reboot", false)]
    [InlineData("https://example.tv/x", "nodots", false)]
    public void ValidateOpenUrl_OnlyPlainLinksAndPackageNames(string url, string? app, bool ok)
    {
        Assert.Equal(ok, HomeAssistantConnector.ValidateOpenUrl(new OpenUrlCommand(url, app)) is null);
    }

    [Fact]
    public async Task OpenUrl_CallsAdbCommand_WithTheLinkQuoted()
    {
        var http = new FakeHttp(_ => FakeHttp.Json("[]"));
        var ok = await Connector(http).OpenUrlAsync("media_player.fire_tv",
            new OpenUrlCommand("https://example.tv/pl/2026-12-06/eve-ful", null), TestContext.Current.CancellationToken);

        Assert.True(ok);
        var request = Assert.Single(http.Requests);
        Assert.Equal("/api/services/androidtv/adb_command", request.Path);
        var body = JsonNode.Parse(request.Body!)!.AsObject();
        Assert.Equal("media_player.fire_tv", (string?)body["entity_id"]);
        Assert.Equal("am start -a android.intent.action.VIEW -d 'https://example.tv/pl/2026-12-06/eve-ful' com.amazon.cloud9",
            (string?)body["command"]);
    }

    [Fact]
    public async Task OpenUrl_NotAMediaPlayer_SendsNothing()
    {
        var http = new FakeHttp(_ => FakeHttp.Json("[]"));
        var ok = await Connector(http).OpenUrlAsync("light.kitchen",
            new OpenUrlCommand("https://example.tv/x", null), TestContext.Current.CancellationToken);

        Assert.False(ok);
        Assert.Empty(http.Requests);
    }
}

public class MediaEndpointTests(ControlsFactory factory) : IClassFixture<ControlsFactory>
{
    private static HttpRequestMessage Post(string url, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
        request.Headers.Add(ControlsAuth.RequestHeader, "1");
        return request;
    }

    private async Task<HttpClient> SignedIn()
    {
        var client = factory.CreateClient();
        await client.SendAsync(Post("/api/auth/login", new { password = ControlsFactory.Password }), TestContext.Current.CancellationToken);
        return client;
    }

    private (string Path, string? Body) LastService() =>
        factory.HomeAssistant.Requests.Last(r => r.Path.StartsWith("/api/services/")) is var r ? (r.Path, r.Body) : default;

    [Theory]
    [InlineData("next", "/api/services/media_player/media_next_track")]
    [InlineData("previous", "/api/services/media_player/media_previous_track")]
    [InlineData("play_pause", "/api/services/media_player/media_play_pause")]
    public async Task Transport_CallsTheRightService(string action, string service)
    {
        var client = await SignedIn();

        var response = await client.SendAsync(
            Post("/api/home/entities/media_player.kitchen/media", new { action }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(service, LastService().Path);
    }

    [Fact]
    public async Task Volume_IsSentAsAFraction()
    {
        var client = await SignedIn();

        await client.SendAsync(
            Post("/api/home/entities/media_player.kitchen/media", new { action = "volume", volume = 40 }), TestContext.Current.CancellationToken);

        var (path, body) = LastService();
        Assert.Equal("/api/services/media_player/volume_set", path);
        Assert.Equal(0.4, JsonNode.Parse(body!)!["volume_level"]!.GetValue<double>());
    }

    [Fact]
    public async Task NotSignedIn_Is401()
    {
        var response = await factory.CreateClient().SendAsync(
            Post("/api/home/entities/media_player.kitchen/media", new { action = "next" }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task UnknownPlayerArtwork_Is404()
    {
        var response = await factory.CreateClient().GetAsync(
            "/api/home/entities/media_player.nope/artwork", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
