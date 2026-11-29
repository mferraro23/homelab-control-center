import { type NodeSummary } from '../types/NodeSummary'
import { formatAgo, formatCores, formatGiB, formatUsage } from '../format'

// One <tr> per node. A <tr> is only valid inside a <table> (inside <tbody>),
// so this component is only ever rendered by NodeTable.
// `asOf` is when the data was fetched. "Last heartbeat 3 min ago" is measured from
// then, not from new Date() during render, so rendering stays pure (same props, same output).
function NodeRow({ node, asOf }: { node: NodeSummary; asOf: Date }) {
  return (
    <tr>
      <td>{node.name}</td>
      <td>
        {node.status}
        {/* Only unhealthy nodes get an explanation: what Kubernetes says is wrong, and
            how long since the node last checked in. */}
        {node.statusMessage && (
          <p className="node-problem">
            {node.statusMessage}
            {node.lastHeartbeat && ` Last heartbeat ${formatAgo(node.lastHeartbeat, asOf)}.`}
          </p>
        )}
      </td>
      <td>{formatUsage(node.cpuUsedCores, node.cpuCores, formatCores)}</td>
      <td>{formatUsage(node.memoryUsedBytes, node.memoryBytes, formatGiB)}</td>
    </tr>
  )
}

export default NodeRow
