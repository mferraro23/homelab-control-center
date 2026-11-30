using System.Net;
using System.Text.Json.Nodes;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.Options;

namespace api.Tests;

public class HomeAssistantConnectorTests
{
    // Trimmed from Home Assistant's GET /api/states.
    private const string States = """
        [
          { "entity_id": "light.kitchen", "state": "on", "attributes": { "friendly_name": "Kitchen", "brightness": 128 }, "last_changed": "2026-11-30T13:00:00+00:00" },
          { "entity_id": "light.hall", "state": "off", "attributes": { "friendly_name": "Hall" }, "last_changed": "2026-11-30T12:00:00+00:00" },
          { "entity_id": "media_player.living_room", "state": "playing", "attributes": { "friendly_name": "Living room", "media_title": "Song", "media_artist": "Band" }, "last_changed": "2026-11-30T13:30:00+00:00" },
          { "entity_id": "sensor.temperature", "state": "21.5", "attributes": { "friendly_name": "Temperature" }, "last_changed": "2026-11-30T13:30:00+00:00" }
        ]
        """;

    private static readonly string[] Domains = ["light", "switch", "fan", "media_player"];

    [Fact]
    public void Parse_KeepsOnlyTheChosenDomains_Sorted()
    {
        var result = HomeAssistantConnector.Parse(JsonNode.Parse(States)!.AsArray(), Domains);

        // Lights first (by name), then media players; the sensor is left out.
        Assert.Equal(["light.hall", "light.kitchen", "media_player.living_room"], result.Entities.Select(e => e.EntityId));
    }

    [Fact]
    public void Parse_AddsAUsefulDetail()
    {
        var result = HomeAssistantConnector.Parse(JsonNode.Parse(States)!.AsArray(), Domains);

        Assert.Equal("50%", result.Entities.Single(e => e.EntityId == "light.kitchen").Detail); // 128 of 255
        Assert.Null(result.Entities.Single(e => e.EntityId == "light.hall").Detail);
        Assert.Equal("Song · Band", result.Entities.Single(e => e.Domain == "media_player").Detail);
        Assert.Equal("Kitchen", result.Entities.Single(e => e.EntityId == "light.kitchen").Name);
    }

    [Fact]
    public async Task Fetch_SendsTheTokenAsBearer()
    {
        var http = new FakeHttp(_ => FakeHttp.Json(States));

        await Connector(http).FetchAsync(TestContext.Current.CancellationToken);

        var request = http.Requests.Single().Request;
        Assert.Equal("/api/states", request.RequestUri!.AbsolutePath);
        Assert.Equal("Bearer", request.Headers.Authorization?.Scheme);
        Assert.Equal("token-123", request.Headers.Authorization?.Parameter);
    }

    [Fact]
    public async Task Fetch_BadToken_SaysWhatToDo()
    {
        var http = new FakeHttp(_ => FakeHttp.Status(HttpStatusCode.Unauthorized));

        var error = await Assert.ThrowsAsync<SourceException>(() => Connector(http).FetchAsync(TestContext.Current.CancellationToken));

        Assert.Contains("long-lived access token", error.Message);
    }

    [Fact]
    public void IsConfigured_NeedsBothAddressAndToken()
    {
        var http = new FakeHttp(_ => FakeHttp.Json("[]"));
        var noToken = new HomeAssistantConnector(http.Factory("http://ha.test/"),
            Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test" }));

        Assert.False(noToken.IsConfigured);
        Assert.True(Connector(http).IsConfigured);
    }

    private static HomeAssistantConnector Connector(FakeHttp http) =>
        new(http.Factory("http://ha.test/"),
            Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test", Token = "token-123" }));
}

public class HomeAssistantToggleTests
{
    private static HomeAssistantConnector Connector(FakeHttp http) =>
        new(http.Factory("http://ha.test/"),
            Options.Create(new HomeAssistantOptions { BaseUrl = "http://ha.test", Token = "token-123" }));

    [Theory]
    [InlineData("light.kitchen", true)]
    [InlineData("switch.coffee_maker_2", true)]
    [InlineData("fan.bedroom", true)]
    [InlineData("input_boolean.guest_mode", true)]
    [InlineData("media_player.living_room", false)]
    [InlineData("light.", false)]
    [InlineData("light.kitchen.extra", false)]
    [InlineData("light.kitchen/../x", false)]
    public void CanToggle_OnlySafeLightSwitchFanIds(string entityId, bool expected)
    {
        Assert.Equal(expected, Connector(new FakeHttp(_ => FakeHttp.Json("[]"))).CanToggle(entityId));
    }

    [Fact]
    public async Task Toggle_BadToken_SaysWhatToDo()
    {
        var http = new FakeHttp(_ => FakeHttp.Status(HttpStatusCode.Unauthorized));

        var error = await Assert.ThrowsAsync<SourceException>(
            () => Connector(http).ToggleAsync("light.kitchen", TestContext.Current.CancellationToken));

        Assert.Contains("long-lived access token", error.Message);
    }
}
