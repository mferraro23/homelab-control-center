using api.Connectors;
using k8s.Models;
using Microsoft.Extensions.Logging;

namespace api.Tests
{
    public class ClusterConnectorTests
    {
        [Theory]
        [InlineData("True", "Ready")]
        [InlineData("False", "NotReady")]
        [InlineData("Unknown", "Unknown")]
        public void ToSummary_MapsReadyCondition(string conditionStatus, string expected)
        {
            var node = GetTestNode(conditionStatus);

            var summary = ClusterConnector.ToSummary(node, usage: null);

            Assert.Equal(expected, summary.Status);
        }

        [Fact]
        public void ToSummary_ReadyNode_HasNoStatusMessage()
        {
            var summary = ClusterConnector.ToSummary(GetTestNode("True"), usage: null);

            Assert.Null(summary.StatusMessage);
        }

        [Fact]
        public void ToSummary_UnhealthyNode_ExplainsWhyAndWhen()
        {
            // What rp3 looked like on Nov 29: heartbeats stopped, control plane marked it Unknown.
            var heartbeat = new DateTime(2026, 11, 29, 15, 25, 52, DateTimeKind.Utc);
            var node = GetTestNode("Unknown");
            node.Status.Conditions[0].Reason = "NodeStatusUnknown";
            node.Status.Conditions[0].Message = "Kubelet stopped posting node status.";
            node.Status.Conditions[0].LastHeartbeatTime = heartbeat;

            var summary = ClusterConnector.ToSummary(node, usage: null);

            Assert.Equal("Unknown", summary.Status);
            Assert.Equal("Kubelet stopped posting node status.", summary.StatusMessage);
            Assert.Equal(new DateTimeOffset(heartbeat), summary.LastHeartbeat);
        }

        [Fact]
        public void ToSummary_ReadsRolesFromLabels()
        {
            var node = GetTestNode("True");
            node.Metadata.Labels = new Dictionary<string, string>
            {
                ["node-role.kubernetes.io/control-plane"] = "true",
                ["node-role.kubernetes.io/master"] = "true",
                ["kubernetes.io/arch"] = "arm64", // not a role
            };

            var summary = ClusterConnector.ToSummary(node, usage: null);

            Assert.Equal(["control-plane", "master"], summary.Roles);
        }

        [Fact]
        public void ToSummary_NoLabels_HasNoRoles()
        {
            var summary = ClusterConnector.ToSummary(GetTestNode("True"), usage: null);

            Assert.Empty(summary.Roles);
        }

        [Fact]
        public void ToSummary_WithoutUsage_LeavesUsageNull()
        {
            var summary = ClusterConnector.ToSummary(GetTestNode("True"), usage: null);

            Assert.Equal(4m, summary.CpuCores);
            Assert.Equal(4m * 1024 * 1024 * 1024, summary.MemoryBytes);
            Assert.Null(summary.CpuUsedCores);
            Assert.Null(summary.MemoryUsedBytes);
        }

        [Fact]
        public void ToSummary_WithUsage_ConvertsQuantities()
        {
            // metrics-server reports CPU in nanocores ("n") and memory in Ki.
            var usage = new NodeMetrics
            {
                Metadata = new V1ObjectMeta { Name = "rp1" },
                Usage = new Dictionary<string, ResourceQuantity>
                {
                    ["cpu"] = new ResourceQuantity("250000000n"),
                    ["memory"] = new ResourceQuantity("1048576Ki"),
                },
            };

            var summary = ClusterConnector.ToSummary(GetTestNode("True"), usage);

            Assert.Equal(0.25m, summary.CpuUsedCores);
            Assert.Equal(1024m * 1024 * 1024, summary.MemoryUsedBytes);
        }

        [Fact(Explicit = true)]
        private static async Task GetNodesTest()
        {
            var client = new k8s.Kubernetes(k8s.KubernetesClientConfiguration.BuildDefaultConfig());
            ILogger<ClusterConnector> logger = new LoggerFactory().CreateLogger<ClusterConnector>();
            var connector = new ClusterConnector(client, logger);
            Assert.NotEmpty(await connector.GetNodesAsync(TestContext.Current.CancellationToken));
        }

        public static V1Node GetTestNode(string conditionStatus)
        {
            return new V1Node
            {
                Metadata = new V1ObjectMeta { Name = "rp1" },
                Status = new V1NodeStatus
                {
                    Conditions = [new V1NodeCondition { Type = "Ready", Status = conditionStatus }],
                    Capacity = new Dictionary<string, ResourceQuantity>
                    {
                        ["cpu"] = new ResourceQuantity("4"),
                        ["memory"] = new ResourceQuantity("4Gi"),
                    },
                },
            };
        }
    }
}
