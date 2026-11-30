using System.Net;
using System.Net.Http.Json;
using api.Auth;

namespace api.Tests;

// The Pi-hole control endpoints, through the real API: sign-in, the request header,
// input checks, and what reaches (a fake) Pi-hole.
public class PiHoleCommandsTests(ControlsFactory factory) : IClassFixture<ControlsFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static HttpRequestMessage Post(string url, object? body = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url);
        if (body is not null) request.Content = JsonContent.Create(body);
        request.Headers.Add(ControlsAuth.RequestHeader, "1");
        return request;
    }

    private async Task<HttpClient> SignedIn()
    {
        var client = factory.CreateClient();
        var response = await client.SendAsync(Post("/api/auth/login", new { password = ControlsFactory.Password }), Ct);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        return client;
    }

    private int PiHoleCalls(string path) =>
        factory.PiHole.Requests.Count(r => r.Method == HttpMethod.Post && r.Path == path);

    [Fact]
    public async Task Pause_NotSignedIn_Is401_AndNothingIsSent()
    {
        var before = PiHoleCalls("/api/dns/blocking");

        var response = await factory.CreateClient().SendAsync(Post("/api/pihole/blocking", new { enabled = false, minutes = 5 }), Ct);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(before, PiHoleCalls("/api/dns/blocking"));
    }

    [Fact]
    public async Task Pause_FiveMinutes_SendsAFiveMinuteTimer()
    {
        var client = await SignedIn();

        var response = await client.SendAsync(Post("/api/pihole/blocking", new { enabled = false, minutes = 5 }), Ct);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Contains(factory.PiHole.Requests, r => r.Path == "/api/dns/blocking" && r.Body == """{"blocking":false,"timer":300}""");
    }

    [Fact]
    public async Task Pause_OddLength_Is400()
    {
        var client = await SignedIn();

        var response = await client.SendAsync(Post("/api/pihole/blocking", new { enabled = false, minutes = 7 }), Ct);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Allow_SendsTheCleanedUpDomain()
    {
        var client = await SignedIn();

        var response = await client.SendAsync(Post("/api/pihole/domains/allow/add", new { domain = " Ads.Example.COM. " }), Ct);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Contains(factory.PiHole.Requests, r => r.Method == HttpMethod.Post && r.Path == "/api/domains/allow/exact"
            && r.Body!.Contains("\"ads.example.com\""));
    }

    [Theory]
    [InlineData("/api/pihole/domains/allow/add", "not a domain!", HttpStatusCode.BadRequest)]
    [InlineData("/api/pihole/domains/regex/add", "a.com", HttpStatusCode.NotFound)]
    [InlineData("/api/pihole/domains/allow/wipe", "a.com", HttpStatusCode.NotFound)]
    public async Task Domains_BadInput_IsRefused(string url, string domain, HttpStatusCode expected)
    {
        var client = await SignedIn();

        var response = await client.SendAsync(Post(url, new { domain }), Ct);

        Assert.Equal(expected, response.StatusCode);
    }

    [Fact]
    public async Task Gravity_StartsInTheBackground_202()
    {
        var client = await SignedIn();

        var response = await client.SendAsync(Post("/api/pihole/gravity"), Ct);

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
    }
}
