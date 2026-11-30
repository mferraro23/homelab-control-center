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

        var request = http.Requests.First(r => r.Path == "/api/states").Request;
        Assert.Equal("Bearer", request.Headers.Authorization?.Scheme);
        Assert.Equal("token-123", request.Headers.Authorization?.Parameter);
    }

    // What HA's template returns for the rooms/devices/integrations lookup.
    private const string Metadata = """
        [
          { "entity_id": "light.kitchen", "area": "Kitchen", "device_id": "dev1", "device_name": "Kitchen light", "model": "H6046", "integration": "govee_light_local" },
          { "entity_id": "light.hall", "area": null, "device_id": null, "device_name": null, "model": null, "integration": null },
          { "entity_id": "media_player.living_room", "area": null, "device_id": "dev2", "device_name": "Living room  ", "model": "Nest Mini", "integration": "music_assistant" }
        ]
        """;

    [Fact]
    public async Task Fetch_AddsRoomDeviceAndIntegration_FromHAsTemplate()
    {
        var http = new FakeHttp(request => FakeHttp.Json(request.RequestUri!.AbsolutePath == "/api/template" ? Metadata : States));

        var result = (HomeSummary)await Connector(http).FetchAsync(TestContext.Current.CancellationToken);

        var kitchen = result.Entities.Single(e => e.EntityId == "light.kitchen");
        Assert.Equal("Kitchen", kitchen.Area);
        Assert.Equal("dev1", kitchen.DeviceId);
        Assert.Equal("govee_light_local", kitchen.Integration);
        Assert.Equal("Living room", result.Entities.Single(e => e.Domain == "media_player").DeviceName); // trimmed
        Assert.Contains("is_hidden_entity", http.Requests.Single(r => r.Path == "/api/template").Body);
    }

    [Fact]
    public async Task Fetch_EntityMissingFromTemplate_IsHiddenInHA_AndLeftOut()
    {
        // The template skips entities hidden in HA; light.hall isn't in this result.
        var metadata = """[{ "entity_id": "light.kitchen", "area": "Kitchen" }]""";
        var http = new FakeHttp(request => FakeHttp.Json(request.RequestUri!.AbsolutePath == "/api/template" ? metadata : States));

        var result = (HomeSummary)await Connector(http).FetchAsync(TestContext.Current.CancellationToken);

        Assert.Equal(["light.kitchen"], result.Entities.Select(e => e.EntityId));
    }

    [Fact]
    public async Task Fetch_TemplateRefused_StillShowsEverything_WithoutRooms()
    {
        // A non-admin token can't render templates (HA answers 401 to /api/template only).
        var http = new FakeHttp(request => request.RequestUri!.AbsolutePath == "/api/template"
            ? FakeHttp.Status(HttpStatusCode.Forbidden)
            : FakeHttp.Json(States));

        var result = (HomeSummary)await Connector(http).FetchAsync(TestContext.Current.CancellationToken);

        Assert.Equal(3, result.Entities.Count);
        Assert.All(result.Entities, e => Assert.Null(e.Area));
    }

    [Fact]
    public async Task Fetch_CachesTheTemplate_ForAMinute()
    {
        var http = new FakeHttp(request => FakeHttp.Json(request.RequestUri!.AbsolutePath == "/api/template" ? Metadata : States));
        var connector = Connector(http);

        await connector.FetchAsync(TestContext.Current.CancellationToken);
        await connector.FetchAsync(TestContext.Current.CancellationToken);

        Assert.Single(http.Requests, r => r.Path == "/api/template");
        Assert.Equal(2, http.Requests.Count(r => r.Path == "/api/states"));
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
