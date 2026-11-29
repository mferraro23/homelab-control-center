using k8s;
using k8s.Autorest;
using k8s.Models;

namespace api.Connectors
{
    public class ClusterConnector(IKubernetes client, ILogger<ClusterConnector> logger)
    {
        public async Task<IReadOnlyList<NodeSummary>> GetNodesAsync(CancellationToken ct)
        {

            var nodes = await client.CoreV1.ListNodeAsync(cancellationToken: ct);

            NodeMetricsList? metrics = null;
            try
            {
                metrics = await client.GetKubernetesNodesMetricsAsync();
            }
            catch (HttpRequestException ex)
            {
                logger.LogWarning(ex, "Node metrics unavailable; returning nodes without usage");
            }
            catch (HttpOperationException ex)
            {
                logger.LogWarning(ex, "Node metrics unavailable; returning nodes without usage");
            }

            var usageByNode = metrics?.Items.ToDictionary(m => m.Metadata.Name) ?? [];
            var nodeSummaries = nodes.Items.Select(node =>
            {
                usageByNode.TryGetValue(node.Metadata.Name, out var usage);
                return ToSummary(node, usage);
            }).ToList();

            return nodeSummaries;
        }

        public static NodeSummary ToSummary(V1Node node, NodeMetrics? usage)
        {
            // The "Ready" condition is the kubelet's heartbeat. When it goes stale, the
            // control plane flips it to Unknown and fills in why (Reason/Message).
            var ready = node.Status.Conditions?.FirstOrDefault(c => c.Type == "Ready");
            var status = ready?.Status switch
            {
                "True" => "Ready",
                "False" => "NotReady",
                _ => "Unknown"
            };

            return new NodeSummary(
                Name: node.Metadata.Name,
                Status: status,
                CpuCores: node.Status.Capacity["cpu"].ToDecimal(),
                CpuUsedCores: usage?.Usage["cpu"].ToDecimal(),
                MemoryBytes: node.Status.Capacity["memory"].ToDecimal(),
                MemoryUsedBytes: usage?.Usage["memory"].ToDecimal(),
                // Only explain a node that isn't healthy; a Ready node's message is noise.
                StatusMessage: status == "Ready" ? null : ready?.Message ?? ready?.Reason,
                LastHeartbeat: ready?.LastHeartbeatTime is { } heartbeat
                    ? new DateTimeOffset(DateTime.SpecifyKind(heartbeat, DateTimeKind.Utc))
                    : null,
                // Roles are labels like "node-role.kubernetes.io/control-plane=true".
                // The role name is the part after the slash.
                Roles: (node.Metadata.Labels ?? new Dictionary<string, string>())
                    .Keys
                    .Where(key => key.StartsWith(RoleLabelPrefix, StringComparison.Ordinal))
                    .Select(key => key[RoleLabelPrefix.Length..])
                    .Order()
                    .ToList()
            );
        }

        private const string RoleLabelPrefix = "node-role.kubernetes.io/";
    }

    public record NodeSummary(
        string Name,
        string Status,
        decimal CpuCores,
        decimal? CpuUsedCores,
        decimal MemoryBytes,
        decimal? MemoryUsedBytes,
        string? StatusMessage,
        DateTimeOffset? LastHeartbeat,
        IReadOnlyList<string> Roles);
}
