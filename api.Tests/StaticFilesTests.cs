using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace api.Tests;

// The API serves the built React app in production. These tests give it a
// throwaway web root with a fake index.html and bundle, instead of a real build.
public sealed class StaticFilesTests : IDisposable
{
    private readonly string webRoot = Directory.CreateTempSubdirectory("wwwroot-").FullName;
    private readonly WebApplicationFactory<Program> factory;

    public StaticFilesTests()
    {
        File.WriteAllText(Path.Combine(webRoot, "index.html"), "<!doctype html><title>test</title>");
        Directory.CreateDirectory(Path.Combine(webRoot, "assets"));
        File.WriteAllText(Path.Combine(webRoot, "assets", "index-abc123.js"), "console.log('hi')");

        factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(builder => builder.UseWebRoot(webRoot));
    }

    [Fact]
    public async Task Root_ServesIndexHtml_ThatIsAlwaysRevalidated()
    {
        var response = await factory.CreateClient().GetAsync("/", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.True(response.Headers.CacheControl?.NoCache);
    }

    [Fact]
    public async Task HashedAsset_IsCachedForAYear()
    {
        var response = await factory.CreateClient()
            .GetAsync("/assets/index-abc123.js", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(TimeSpan.FromDays(365), response.Headers.CacheControl?.MaxAge);
    }

    [Fact]
    public async Task ApiRoutes_StillWin()
    {
        var response = await factory.CreateClient().GetAsync("/api/health", TestContext.Current.CancellationToken);

        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
    }

    public void Dispose()
    {
        factory.Dispose();
        Directory.Delete(webRoot, recursive: true);
    }
}
