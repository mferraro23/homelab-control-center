using System.Net;
using System.Net.Http.Json;
using k8s;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace api.Tests;

public class ClusterNodesEndpointTests(WebApplicationFactory<Program> factory)
    : IClassFixture<WebApplicationFactory<Program>>
{
    [Fact]
    public async Task Nodes_ClusterUnreachable_Returns502Problem()
    {
        var ct = TestContext.Current.CancellationToken;

        // Swap the real Kubernetes client for one pointed at a port nothing listens on.
        // The connection is refused, which surfaces as HttpRequestException, the same
        // thing that happens when Tailscale is down or RP1 is off.
        var client = factory
            .WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
                services.AddSingleton<IKubernetes>(new Kubernetes(
                    new KubernetesClientConfiguration { Host = "http://127.0.0.1:1" }))))
            .CreateClient();

        var response = await client.GetAsync("/api/cluster/nodes", ct);

        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>(ct);
        Assert.Equal("Node Cluster Unreachable", problem?.Title);
    }
}
