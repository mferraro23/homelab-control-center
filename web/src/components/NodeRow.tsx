import { type NodeSummary } from '../types/NodeSummary'
import { formatCores, formatGiB, formatUsage } from '../format'

// One <tr> per node. A <tr> is only valid inside a <table> (inside <tbody>),
// so this component is only ever rendered by NodeTable.
function NodeRow({ node }: { node: NodeSummary }) {
  return (
    <tr>
      <td>{node.name}</td>
      <td>{node.status}</td>
      <td>{formatUsage(node.cpuUsedCores, node.cpuCores, formatCores)}</td>
      <td>{formatUsage(node.memoryUsedBytes, node.memoryBytes, formatGiB)}</td>
    </tr>
  )
}

export default NodeRow
