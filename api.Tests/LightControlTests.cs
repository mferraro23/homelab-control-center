using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using api.Auth;
using api.Connectors;
using api.Sources;
using Microsoft.Extensions.DependencyInjection;

namespace api.Tests;

public class LightStateTests
{
    // Trimmed from your Govee light strip (local integration) while it's on.
    private const string GoveeAttributes = """
        {
          "supported_color_modes": ["color_temp", "rgb"], "color_mode": "rgb",
          "brightness": 128, "rgb_color": [255, 120, 0], "color_temp_kelvin": null,
          "min_color_temp_kelvin": 2000, "max_color_temp_kelvin": 9000,
          "effect": "none", "effect_list": ["none", "aurora", "rainbow"]
        }
        """;

    [Fact]
    public void ToLight_ReadsCapabilitiesAndCurrentSetting()
    {
        var light = HomeAssistantConnector.ToLight("on", JsonNode.Parse(GoveeAttributes)!.AsObject());

        Assert.True(light.CanDim);
        Assert.True(light.CanColor);
        Assert.True(light.CanWhite);
        Assert.Equal(50, light.Brightness); // 128 of 255
        Assert.Equal([255, 120, 0], light.Rgb!);
        Assert.Null(light.ColorTempKelvin); // in color mode, not white
        Assert.Equal((2000, 9000), (light.MinKelvin, light.MaxKelvin));
        Assert.Equal(["aurora", "rainbow"], light.Effects); // "none" isn't an effect to pick
    }

    [Fact]
    public void ToLight_Off_HasCapabilitiesButNoCurrentSetting()
    {
        var light = HomeAssistantConnector.ToLight("off", JsonNode.Parse(GoveeAttributes)!.AsObject());

        Assert.True(light.CanColor);
        Assert.Null(light.Brightness);
        Assert.Null(light.Rgb);
    }

    [Fact]
    public void ToLight_PlainOnOffBulb_CanDoNothingElse()
    {
        var light = HomeAssistantConnector.ToLight("on", JsonNode.Parse("""{ "supported_color_modes": ["onoff"] }""")!.AsObject());

        Assert.False(light.CanDim);
        Assert.False(light.CanColor);
        Assert.False(light.CanWhite);
    }

    public static LightState Color => new(true, true, true, 50, [255, 0, 0], null, 2000, 9000, null, ["aurora", "rainbow"]);

    [Theory]
    [InlineData(80, null, null, null, true)] // brightness alone
    [InlineData(null, null, 2700, null, true)] // warm white
    [InlineData(null, null, null, "aurora", true)]
    [InlineData(null, null, null, null, false)] // nothing to do
    [InlineData(0, null, null, null, false)] // 0% is "off": use the switch
    [InlineData(101, null, null, null, false)]
    [InlineData(null, null, 1500, null, false)] // below this light's warmest white
    [InlineData(null, null, null, "disco", false)] // not one of its effects
    [InlineData(null, null, 3000, "aurora", false)] // white and an effect at once
    public void ValidateLight(int? brightness, int[]? rgb, int? kelvin, string? effect, bool ok)
    {
        var why = HomeAssistantConnector.ValidateLight(new LightCommand(brightness, rgb, kelvin, effect), Color);

        Assert.Equal(ok, why is null);
    }

    [Theory]
    [InlineData(new[] { 255, 0, 0 }, true)]
    [InlineData(new[] { 255, 0 }, false)]
    [InlineData(new[] { 255, 0, 300 }, false)]
    public void ValidateLight_Rgb(int[] rgb, bool ok)
    {
        Assert.Equal(ok, HomeAssistantConnector.ValidateLight(new LightCommand(null, rgb, null, null), Color) is null);
    }

    [Fact]
    public void ValidateLight_ColorOnAWhiteOnlyBulb_IsRefused()
    {
        var whiteOnly = Color with { CanColor = false };

        Assert.NotNull(HomeAssistantConnector.ValidateLight(new LightCommand(null, [255, 0, 0], null, null), whiteOnly));
    }
}

public class LightEndpointTests(ControlsFactory factory) : IClassFixture<ControlsFactory>
{
    private static HttpRequestMessage Post(string url, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
        request.Headers.Add(ControlsAuth.RequestHeader, "1");
        return request;
    }

    // The endpoint checks a command against the light in the latest snapshot.
    private void SeedLight()
    {
        var strip = new HomeEntity("light.strip", "light", "Light strip", "on", null, null, Light: LightStateTests.Color);
        factory.Services.GetRequiredService<SnapshotStore>().Set("home",
            new SourceState(true, new HomeSummary([strip]), null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow));
    }

    private async Task<HttpClient> SignedIn()
    {
        var client = factory.CreateClient();
        await client.SendAsync(Post("/api/auth/login", new { password = ControlsFactory.Password }), TestContext.Current.CancellationToken);
        return client;
    }

    [Fact]
    public async Task SetColor_SendsLightTurnOn_WithTheColor()
    {
        SeedLight();
        var client = await SignedIn();

        var response = await client.SendAsync(
            Post("/api/home/entities/light.strip/light", new { rgb = new[] { 255, 120, 0 }, brightnessPct = 60 }),
            TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var call = factory.HomeAssistant.Requests.Last(r => r.Path.StartsWith("/api/services/"));
        Assert.Equal("/api/services/light/turn_on", call.Path);
        var body = JsonNode.Parse(call.Body!)!;
        Assert.Equal("light.strip", body["entity_id"]!.GetValue<string>());
        Assert.Equal(60, body["brightness_pct"]!.GetValue<int>());
        Assert.Equal("[255,120,0]", body["rgb_color"]!.ToJsonString());
    }

    [Fact]
    public async Task UnsupportedSetting_Is400_AndHomeAssistantIsNotCalled()
    {
        SeedLight();
        var client = await SignedIn();
        var before = factory.HomeAssistant.Requests.Count(r => r.Path.StartsWith("/api/services/"));

        var response = await client.SendAsync(
            Post("/api/home/entities/light.strip/light", new { colorTempKelvin = 12000 }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(before, factory.HomeAssistant.Requests.Count(r => r.Path.StartsWith("/api/services/")));
    }

    [Fact]
    public async Task NotSignedIn_Is401()
    {
        SeedLight();

        var response = await factory.CreateClient().SendAsync(
            Post("/api/home/entities/light.strip/light", new { brightnessPct = 50 }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task NotALight_Is400()
    {
        SeedLight();
        var client = await SignedIn();

        var response = await client.SendAsync(
            Post("/api/home/entities/switch.lamp/light", new { brightnessPct = 50 }), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
