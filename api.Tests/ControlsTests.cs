using System.Net;
using System.Net.Http.Json;
using api.Auth;
using api.Connectors;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace api.Tests;

// The API with sign-in turned on and a fake Home Assistant behind it.
public class ControlsFactory : ApiFactory
{
    public const string Password = "correct horse battery staple";

    // HA answers a service call with the list of states that changed; an empty list is fine.
    public FakeHttp HomeAssistant { get; } = new(_ => FakeHttp.Json("[]"));

    // A Pi-hole with no password that accepts every change.
    public FakeHttp PiHole { get; } = new(request => request.RequestUri!.AbsolutePath.StartsWith("/api/domains/")
        ? FakeHttp.Json("""{ "processed": { "errors": [] } }""", HttpStatusCode.Created)
        : FakeHttp.Json("""{ "blocking": "disabled", "timer": 300 }"""));

    protected virtual int LoginAttemptsPerMinute => 1000;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("Auth:Password", Password);
        builder.UseSetting("Auth:LoginAttemptsPerMinute", LoginAttemptsPerMinute.ToString());
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<HomeAssistantConnector>();
            services.AddSingleton(new HomeAssistantConnector(HomeAssistant.Factory("http://ha.test/"),
                Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test", Token = "token-123" })));
            services.RemoveAll<PiHoleConnector>();
            services.AddSingleton(new PiHoleConnector(PiHole.Factory("http://pihole.test/"),
                Options.Create(new PiHoleOptions { BaseUrl = "http://pihole.test" })));
        });
    }
}

public class ControlsTests(ControlsFactory factory) : IClassFixture<ControlsFactory>
{
    private record Me(bool ControlsEnabled, bool SignedIn);

    private static HttpRequestMessage Post(string url, object? body = null, bool fromOwnPage = true)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (fromOwnPage) request.Headers.Add(ControlsAuth.RequestHeader, "1");
        return request;
    }

    // Service calls only (the rooms lookup is a POST too, to /api/template).
    private int HomeAssistantCommands => factory.HomeAssistant.Requests.Count(r => r.Path.StartsWith("/api/services/"));

    private async Task<HttpClient> SignedInClient()
    {
        var client = factory.CreateClient(); // keeps cookies between requests, like a browser
        var response = await client.SendAsync(
            Post("/api/auth/login", new { password = ControlsFactory.Password }), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        return client;
    }

    [Fact]
    public async Task Me_BeforeSignIn_SaysControlsAreOnButNotSignedIn()
    {
        var me = await factory.CreateClient().GetFromJsonAsync<Me>("/api/auth/me", TestContext.Current.CancellationToken);

        Assert.Equal(new Me(ControlsEnabled: true, SignedIn: false), me);
    }

    [Fact]
    public async Task Login_RightPassword_SetsASafeCookie()
    {
        var client = factory.CreateClient(new() { HandleCookies = false });

        var response = await client.SendAsync(
            Post("/api/auth/login", new { password = ControlsFactory.Password }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var cookie = response.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith(ControlsAuth.CookieName));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Login_WrongPassword_Is401()
    {
        var response = await factory.CreateClient().SendAsync(
            Post("/api/auth/login", new { password = "nope" }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Login_WithoutTheHeader_IsRefused()
    {
        var response = await factory.CreateClient().SendAsync(
            Post("/api/auth/login", new { password = ControlsFactory.Password }, fromOwnPage: false),
            TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Toggle_NotSignedIn_Is401_AndHomeAssistantIsNotCalled()
    {
        var before = HomeAssistantCommands;

        var response = await factory.CreateClient().SendAsync(
            Post("/api/home/entities/light.kitchen/toggle"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(before, HomeAssistantCommands);
    }

    [Fact]
    public async Task Toggle_SignedIn_CallsHomeAssistantsToggleService()
    {
        var client = await SignedInClient();

        var response = await client.SendAsync(
            Post("/api/home/entities/light.kitchen/toggle"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var call = factory.HomeAssistant.Requests.Last(r => r.Path.StartsWith("/api/services/"));
        Assert.Equal("/api/services/light/toggle", call.Path);
        Assert.Contains("\"entity_id\":\"light.kitchen\"", call.Body);
        Assert.Equal("token-123", call.Request.Headers.Authorization?.Parameter);
    }

    [Fact]
    public async Task Toggle_SignedIn_ButWithoutTheHeader_IsRefused()
    {
        // What a request started by another site looks like: it may carry the cookie,
        // but it can't add our custom header.
        var client = await SignedInClient();
        var before = HomeAssistantCommands;

        var response = await client.SendAsync(
            Post("/api/home/entities/light.kitchen/toggle", fromOwnPage: false), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(before, HomeAssistantCommands);
    }

    [Theory]
    [InlineData("media_player.living_room")] // shown, but not toggleable
    [InlineData("lock.front_door")] // not a domain we toggle at all (a lock needs more care than a tap)
    [InlineData("light.kitchen%2F..%2Fother")] // trying to escape the service URL
    [InlineData("light.Kitchen")] // HA entity IDs are lowercase
    public async Task Toggle_AnythingButALightSwitchOrFan_Is400(string entityId)
    {
        var client = await SignedInClient();
        var before = HomeAssistantCommands;

        var response = await client.SendAsync(
            Post($"/api/home/entities/{entityId}/toggle"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(before, HomeAssistantCommands);
    }

    [Fact]
    public async Task PlayPause_SignedIn_CallsMediaPlayPause()
    {
        var client = await SignedInClient();

        var response = await client.SendAsync(
            Post("/api/home/entities/media_player.living_room/play-pause"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var call = factory.HomeAssistant.Requests.Last(r => r.Path.StartsWith("/api/services/"));
        Assert.Equal("/api/services/media_player/media_play_pause", call.Path);
        Assert.Contains("\"entity_id\":\"media_player.living_room\"", call.Body);
    }

    [Theory]
    [InlineData("light.kitchen")] // lights toggle; they don't play
    [InlineData("media_player.Living")]
    public async Task PlayPause_AnythingButAMediaPlayer_Is400(string entityId)
    {
        var client = await SignedInClient();
        var before = HomeAssistantCommands;

        var response = await client.SendAsync(
            Post($"/api/home/entities/{entityId}/play-pause"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(before, HomeAssistantCommands);
    }

    [Theory]
    [InlineData("scene.movie_time", "/api/services/scene/turn_on")]
    [InlineData("script.good_night", "/api/services/script/turn_on")]
    public async Task Activate_SignedIn_RunsTheSceneOrScript(string entityId, string service)
    {
        var client = await SignedInClient();

        var response = await client.SendAsync(
            Post($"/api/home/entities/{entityId}/activate"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var call = factory.HomeAssistant.Requests.Last(r => r.Path.StartsWith("/api/services/"));
        Assert.Equal(service, call.Path);
        Assert.Contains($"\"entity_id\":\"{entityId}\"", call.Body);
    }

    [Theory]
    [InlineData("light.kitchen")] // lights toggle; they aren't "run"
    [InlineData("automation.wake_up")] // automations aren't scene buttons
    [InlineData("script.Good_Night")] // HA entity IDs are lowercase
    [InlineData("script.good_night%2F..%2Fother")]
    public async Task Activate_AnythingButASceneOrScript_Is400(string entityId)
    {
        var client = await SignedInClient();
        var before = HomeAssistantCommands;

        var response = await client.SendAsync(
            Post($"/api/home/entities/{entityId}/activate"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(before, HomeAssistantCommands);
    }

    [Fact]
    public async Task Activate_NotSignedIn_Is401()
    {
        var before = HomeAssistantCommands;

        var response = await factory.CreateClient().SendAsync(
            Post("/api/home/entities/script.good_night/activate"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(before, HomeAssistantCommands);
    }

    [Fact]
    public async Task PlayPause_NotSignedIn_Is401()
    {
        var response = await factory.CreateClient().SendAsync(
            Post("/api/home/entities/media_player.living_room/play-pause"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Logout_EndsTheSession()
    {
        var client = await SignedInClient();

        await client.SendAsync(Post("/api/auth/logout"), TestContext.Current.CancellationToken);
        var me = await client.GetFromJsonAsync<Me>("/api/auth/me", TestContext.Current.CancellationToken);

        Assert.False(me!.SignedIn);
    }
}

// No Auth:Password set: controls are off for everyone.
public class ControlsOffTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task NoPasswordSet_LoginIsRefused_AndMeSaysSo()
    {
        var client = factory.CreateClient();
        using var login = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { password = "" }),
        };
        login.Headers.Add(ControlsAuth.RequestHeader, "1");

        var response = await client.SendAsync(login, TestContext.Current.CancellationToken);
        var me = await client.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/auth/me", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.False(me.GetProperty("controlsEnabled").GetBoolean());
    }
}

public class LoginRateLimitFactory : ControlsFactory
{
    protected override int LoginAttemptsPerMinute => 2;
}

public class LoginRateLimitTests(LoginRateLimitFactory factory) : IClassFixture<LoginRateLimitFactory>
{
    [Fact]
    public async Task TooManyGuesses_Is429()
    {
        var client = factory.CreateClient();
        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 3; i++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
            {
                Content = JsonContent.Create(new { password = "guess" + i }),
            };
            request.Headers.Add(ControlsAuth.RequestHeader, "1");
            statuses.Add((await client.SendAsync(request, TestContext.Current.CancellationToken)).StatusCode);
        }

        Assert.Equal([HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized, HttpStatusCode.TooManyRequests], statuses);
    }
}
