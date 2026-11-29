using api.Connectors;
using k8s;
using k8s.Autorest;
using System.Net;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<IKubernetes>(_ =>
    {
        var kubeConfig = KubernetesClientConfiguration.BuildDefaultConfig();
        return new Kubernetes(kubeConfig);
    }
);
builder.Services.AddSingleton<ClusterConnector>();
builder.Services.AddProblemDetails();

var app = builder.Build();

app.MapGet("/api/health", () => Results.Ok(new { status = "OK" }));
app.MapGet("/api/cluster/nodes", async (ClusterConnector cluster, ILogger<Program> logger, CancellationToken ct) =>
{
    IReadOnlyList<NodeSummary> nodeSummaries;
    try
    {
        nodeSummaries = await cluster.GetNodesAsync(ct);
    }
    catch (OperationCanceledException) when (ct.IsCancellationRequested)
    {
        // The browser went away mid-request (page refresh, tab closed, fetch aborted).
        // Nobody is waiting for an answer, so this isn't an error: stop quietly.
        // The `when` filter matters: a timeout also throws OperationCanceledException,
        // but without `ct` being cancelled, and that one *should* stay an error.
        return Results.Empty;
    }
    catch (HttpRequestException ex)
    {
        logger.LogError(ex, "Error retrieving node summaries");
        
        return Results.Problem(
            detail: "An error occurred while retrieving node summaries.",
            statusCode: StatusCodes.Status502BadGateway,
            title: "Node Cluster Unreachable"
        );
    }
    catch (HttpOperationException ex)
    {
        // The cluster answered but refused. The specific reason goes to the log for the owner.
        // The browser still gets a 502: its own request was fine, and a 401 would wrongly
        // tell it that *it* needs to log in.
        var reason = ex.Response.StatusCode switch
        {
            HttpStatusCode.Unauthorized => "Kubernetes rejected our credentials (401). Check the kubeconfig or ServiceAccount token.",
            HttpStatusCode.Forbidden => "Kubernetes denied access (403). Check that RBAC allows listing nodes.",
            _ => $"Kubernetes returned HTTP {(int)ex.Response.StatusCode}."
        };
        logger.LogError(ex, "Error retrieving node summaries: {Reason}", reason);
        return Results.Problem(
            detail: "There was an error reaching the node cluster.",
            statusCode: StatusCodes.Status502BadGateway,
            title: "Node Cluster Unreachable"
        );
    }
    return Results.Ok(nodeSummaries);
});

app.Run();
