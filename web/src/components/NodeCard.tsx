import { type NodeSummary } from '../types/NodeSummary'
import { formatAgo, formatCores, formatGiB, percentOf } from '../format'
import IssueIcon from './IssueIcon'
import UsageBar from './UsageBar'

// `asOf` is when the data was fetched. "Last heartbeat 3 min ago" is measured from
// then, not from new Date() during render, so rendering stays pure (same props, same output).
function NodeCard({ node, asOf }: { node: NodeSummary; asOf: Date }) {
  // Only unhealthy nodes get an explanation: what Kubernetes says is wrong, and
  // how long since the node last checked in.
  const problem = node.statusMessage
    ? node.statusMessage +
      (node.lastHeartbeat ? ` Last heartbeat ${formatAgo(node.lastHeartbeat, asOf)}.` : '')
    : null

  const unavailable = node.cpuUsedCores === null ? ' (usage unavailable)' : ''

  return (
    // The status class lets CSS colour the badge and outline unhealthy cards.
    <article className={`node-card status-${node.status.toLowerCase()}`}>
      <header className="node-header">
        <h3 className="node-name">{node.name}</h3>
        <span className="node-status">
          <span className="badge">
            <span className="dot" aria-hidden="true" />
            {node.status}
          </span>
          {problem && <IssueIcon message={problem} label={`Why ${node.name} is ${node.status}`} />}
        </span>
      </header>
      <UsageBar
        label="CPU"
        percent={percentOf(node.cpuUsedCores, node.cpuCores)}
        detail={
          node.cpuUsedCores === null
            ? `${formatCores(node.cpuCores)} cores${unavailable}`
            : `${formatCores(node.cpuUsedCores)} of ${formatCores(node.cpuCores)} cores`
        }
      />
      <UsageBar
        label="Memory"
        percent={percentOf(node.memoryUsedBytes, node.memoryBytes)}
        detail={
          node.memoryUsedBytes === null
            ? `${formatGiB(node.memoryBytes)}${unavailable}`
            : `${formatGiB(node.memoryUsedBytes)} of ${formatGiB(node.memoryBytes)}`
        }
      />
    </article>
  )
}

export default NodeCard
