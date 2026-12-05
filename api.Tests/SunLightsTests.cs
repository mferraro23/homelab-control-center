using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using api.Auth;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.DependencyInjection;

namespace api.Tests;

public class SunLightsTests(ControlsFactory factory) : IClassFixture<ControlsFactory>
{
    // Trimmed from HA's /api/states.
    private const string States = """
        [
          { "entity_id": "sun.sun", "state": "below_horizon",
            "attributes": { "next_setting": "2026-12-06T21:31:00+00:00", "next_rising": "2026-12-06T12:10:00+00:00" } },
          { "entity_id": "automation.sun_tri_lamps_warm_after_sunset", "state": "on",
            "attributes": { "friendly_name": "Sun: Tri-Lamps warm after sunset", "last_triggered": null } },
          { "entity_id": "automation.sun_living_room_lamps_on_at_sunset", "state": "off",
            "attributes": { "friendly_name": "Sun: Living room lamps on at sunset", "last_triggered": "2026-12-05T21:31:02+00:00" } },
          { "entity_id": "automation.porch_motion", "state": "on", "attributes": { "friendly_name": "Porch motion" } },
          { "entity_id": "light.lamp", "state": "on", "attributes": {} }
        ]
        """;

    [Fact]
    public void ParseSun_ReadsTheSunAndOnlyTheSunAutomations()
    {
        var sun = HomeAssistantConnector.ParseSun(JsonNode.Parse(States)!.AsArray());

        Assert.NotNull(sun);
        Assert.False(sun.AboveHorizon);
        Assert.Equal(new DateTimeOffset(2026, 12, 6, 21, 31, 0, TimeSpan.Zero), sun.NextSetting);
        Assert.Equal(new DateTimeOffset(2026, 12, 6, 12, 10, 0, TimeSpan.Zero), sun.NextRising);
        Assert.Equal(["Living room lamps on at sunset", "Tri-Lamps warm after sunset"], sun.Automations.Select(a => a.Name));
        Assert.False(sun.Automations[0].Enabled);
        Assert.NotNull(sun.Automations[0].LastTriggered);
        Assert.True(sun.Automations[1].Enabled);
        Assert.Null(sun.Automations[1].LastTriggered);
    }

    [Fact]
    public void ParseSun_NoSunEntity_IsNull() =>
        Assert.Null(HomeAssistantConnector.ParseSun(JsonNode.Parse("""[ { "entity_id": "light.lamp", "state": "on" } ]""")!.AsArray()));

    [Fact]
    public void ParseSun_AutomationsWithoutTheSunIntegration_StillShowThem()
    {
        var sun = HomeAssistantConnector.ParseSun(JsonNode.Parse("""
            [ { "entity_id": "automation.sun_lamps", "state": "on", "attributes": { "friendly_name": "Sun: Lamps" } } ]
            """)!.AsArray());

        Assert.NotNull(sun);
        Assert.Null(sun.NextSetting);
        Assert.Equal("Lamps", Assert.Single(sun.Automations).Name);
    }

    [Theory]
    [InlineData("automation.sun_lamps", true)]
    [InlineData("automation.sun_", false)]
    [InlineData("automation.porch", false)]
    [InlineData("automation.sun_x/../y", false)]
    [InlineData("script.sun_lamps", false)]
    public void IsSunAutomation_OnlyMatchesThePrefix(string id, bool expected) =>
        Assert.Equal(expected, HomeAssistantConnector.IsSunAutomation(id));

    [Fact]
    public async Task Endpoint_NotSignedIn_Is401()
    {
        var response = await factory.CreateClient().SendAsync(Post(new { enabled = false }), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Endpoint_TurnsEverySunAutomationOff()
    {
        SeedSnapshot();
        var client = await SignedInClient();
        var before = factory.HomeAssistant.Requests.Count;

        var response = await client.SendAsync(Post(new { enabled = false }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var calls = factory.HomeAssistant.Requests.Skip(before).Where(r => r.Path.StartsWith("/api/services/")).ToList();
        Assert.Equal(2, calls.Count);
        Assert.All(calls, c => Assert.Equal("/api/services/automation/turn_off", c.Path));
        Assert.Contains(calls, c => c.Body!.Contains("automation.sun_living_room_lamps_on_at_sunset"));
        Assert.DoesNotContain(calls, c => c.Body!.Contains("porch"));
    }

    [Fact]
    public async Task Endpoint_NoSunAutomations_Is404()
    {
        factory.Services.GetRequiredService<SnapshotStore>().Set("home",
            new SourceState(true, new HomeSummary([], null), null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));
        var client = await SignedInClient();

        var response = await client.SendAsync(Post(new { enabled = true }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private void SeedSnapshot()
    {
        var summary = new HomeSummary([], HomeAssistantConnector.ParseSun(JsonNode.Parse(States)!.AsArray()));
        factory.Services.GetRequiredService<SnapshotStore>().Set("home",
            new SourceState(true, summary, null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));
    }

    private static HttpRequestMessage Post(object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/home/sun-lights") { Content = JsonContent.Create(body) };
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
