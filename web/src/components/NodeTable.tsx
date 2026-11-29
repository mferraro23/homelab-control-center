import { type NodeSummary } from '../types/NodeSummary'
import NodeRow from './NodeRow'

function NodeTable({ nodes, asOf }: { nodes: NodeSummary[]; asOf: Date }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Node</th>
          <th scope="col">Status</th>
          <th scope="col">CPU (cores)</th>
          <th scope="col">Memory</th>
        </tr>
      </thead>
      <tbody>
        {/* key: React uses it to match rows between renders. Node names are unique in a cluster. */}
        {nodes.map((node) => (
          <NodeRow key={node.name} node={node} asOf={asOf} />
        ))}
      </tbody>
    </table>
  )
}

export default NodeTable
