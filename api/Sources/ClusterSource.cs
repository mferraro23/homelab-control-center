using api.Connectors;

namespace api.Sources;

// Puts ClusterConnector behind IDataSource for the poller.
//
// It looks up the connector on each poll instead of taking it in its constructor:
// creating the Kubernetes client reads the kubeconfig (or the pod's ServiceAccount
// token), and that throws when neither exists. Doing it here turns "no kubeconfig"
// into an error on the Cluster page instead of an API that won't start, so Pi-hole
// and the rest still work.
public class ClusterSource(IServiceProvider services) : IDataSource
{
    public string Key => "cluster";
    public string DisplayName => "Kubernetes";
    public bool IsConfigured => true; // kubeconfig on a laptop, the ServiceAccount in a pod

    public async Task<object> FetchAsync(CancellationToken ct) =>
        await services.GetRequiredService<ClusterConnector>().GetNodesAsync(ct);
}
