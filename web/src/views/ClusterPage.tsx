import IssueIcon from '../components/IssueIcon'
import Meter from '../components/Meter'
import { byName, displayRoles, readyCount, statusLabel } from '../cluster'
import { formatAgo, formatCores, formatGiB, percentOf } from '../format'
import { type NodeSummary } from '../types/NodeSummary'
import { type Polled } from '../live'
import { type Health } from './types'

type Props = { health: Polled<Health>; nodes: Polled<NodeSummary[]> }

// Layout A: the admin view. One card per node; healthy ones stay quiet, and a node
// with a problem turns orange and says why.
function ClusterPage({ health, nodes }: Props) {
  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-title">
            <span className="page-tag tag-neutral">k3s</span>
            <h1>Cluster</h1>
          </div>
          <p className="subtitle">k3s nodes on your Raspberry Pis</p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          {nodes.updatedAt && (
            <span className={`num ${nodes.error ? 'text-warn' : ''}`}>
              {nodes.error ? 'Stale since ' : 'Updated '}
              {nodes.updatedAt.toLocaleTimeString()}
              {nodes.error && (
                <IssueIcon label="Why the node data is stale" message={`Couldn't refresh: ${nodes.error}`} />
              )}
            </span>
          )}
        </div>
      </header>

      {nodes.data && nodes.data.length > 0 && (
        <span className="chip count num">
          {readyCount(nodes.data)} of {nodes.data.length} ready
        </span>
      )}

      <NodesState nodes={nodes} />

      {nodes.data && nodes.data.length > 0 && nodes.updatedAt && (
        <div className="node-cards">
          {byName(nodes.data).map((node) => (
            <NodeCard key={node.name} node={node} asOf={nodes.updatedAt!} />
          ))}
        </div>
      )}
    </>
  )
}

// One node as a card: name and roles, status, CPU and memory. A healthy node stays
// quiet; one with a problem turns orange and says why, written out (no hover needed).
export function NodeCard({ node, asOf }: { node: NodeSummary; asOf: Date }) {
  const healthy = node.status === 'Ready'
  return (
    <article className={`node-card ${healthy ? '' : 'node-card-attn'}`} aria-label={node.name}>
      <header className="node-card-head">
        <span className="node-name">{node.name}</span>
        {displayRoles(node).map((role) => (
          <span key={role} className="chip tag">
            {role}
          </span>
        ))}
        <span className={`status node-card-status ${healthy ? '' : 'text-warn'}`}>
          <i className={`dot ${healthy ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
          {statusLabel(node)}
        </span>
      </header>

      {!healthy && (
        <p className="node-card-why">
          {node.statusMessage ?? 'No details from Kubernetes.'}
          {/* A Ready node is checking in right now; the heartbeat only matters when it isn't. */}
          {` Last seen ${node.lastHeartbeat ? formatAgo(node.lastHeartbeat, asOf) : 'never'}.`}
        </p>
      )}

      <hr className="node-divider" />

      <Metric
        label={`${node.name} CPU`}
        name="CPU"
        percent={percentOf(node.cpuUsedCores, node.cpuCores)}
        detail={
          node.cpuUsedCores === null
            ? `${formatCores(node.cpuCores)} cores`
            : `${formatCores(node.cpuUsedCores)} / ${formatCores(node.cpuCores)} cores`
        }
      />
      <Metric
        label={`${node.name} memory`}
        name="MEM"
        percent={percentOf(node.memoryUsedBytes, node.memoryBytes)}
        detail={
          node.memoryUsedBytes === null
            ? formatGiB(node.memoryBytes)
            : `${formatGiB(node.memoryUsedBytes).replace(' GiB', '')} / ${formatGiB(node.memoryBytes)}`
        }
      />
    </article>
  )
}

function Metric({ label, name, percent, detail }: { label: string; name: string; percent: number | null; detail: string }) {
  return (
    <div className="metric">
      <div className="metric-top num">
        <span>
          {name}
          <span className={`metric-value ${percent === null ? 'text-faint' : ''}`}>
            {percent === null ? 'n/a' : `${Math.round(percent)}%`}
          </span>
        </span>
        <span>{detail}</span>
      </div>
      <Meter label={label} percent={percent} />
    </div>
  )
}

// `short` drops the word "API" where a label next to it already says so.
export function ApiState({ health, short = false }: { health: Polled<Health>; short?: boolean }) {
  const prefix = short ? '' : 'API '
  if (health.error) {
    return (
      <span className="text-warn">
        <i className="dot dot-warn" aria-hidden="true" />
        {prefix}unreachable
        <IssueIcon label="Why the API is unreachable" message={health.error} />
      </span>
    )
  }
  return (
    <span>
      <i className={`dot ${health.data ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
      {health.data ? `${prefix}connected` : 'Checking…'}
    </span>
  )
}

// Loading, error and empty states, shared by both layouts. No boxes: just a line of text.
export function NodesState({ nodes }: { nodes: Polled<NodeSummary[]> }) {
  if (!nodes.data && nodes.error) {
    return (
      <p className="empty">
        Nodes unavailable
        <IssueIcon label="Why nodes are unavailable" message={nodes.error} align="start" />
      </p>
    )
  }
  if (!nodes.data) return <p className="empty">Loading nodes…</p>
  if (nodes.data.length === 0) return <p className="empty">The cluster reported no nodes.</p>
  return null
}

export default ClusterPage
