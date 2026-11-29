import { type NodeSummary } from '../types/NodeSummary'
import NodeCard from './NodeCard'

// A list of cards. CSS grid with auto-fill makes it as many columns as fit:
// four across on a desktop, one on a phone, with no media queries.
function NodeGrid({ nodes, asOf }: { nodes: NodeSummary[]; asOf: Date }) {
  return (
    <ul className="node-grid">
      {/* key: React uses it to match items between renders. Node names are unique in a cluster. */}
      {nodes.map((node) => (
        <li key={node.name}>
          <NodeCard node={node} asOf={asOf} />
        </li>
      ))}
    </ul>
  )
}

export default NodeGrid
