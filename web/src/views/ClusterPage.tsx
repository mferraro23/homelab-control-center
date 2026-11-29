import IssueIcon from '../components/IssueIcon'
import Meter from '../components/Meter'
import { byName, displayRoles, readyCount, statusLabel } from '../cluster'
import { formatAgo, formatCores, formatGiB, percentOf } from '../format'
import { type NodeSummary } from '../types/NodeSummary'
import { type Polled } from '../usePolledJson'
import { type Health } from './types'

type Props = { health: Polled<Health>; nodes: Polled<NodeSummary[]> }

// Layout A: the admin table. One row per node; healthy rows stay quiet, and a
// node with a problem gets a tinted row, an orange status and a "!" with the reason.
function ClusterPage({ health, nodes }: Props) {
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Cluster</h1>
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
        <table className="node-table">
          <thead>
            <tr>
              <th scope="col">Node</th>
              <th scope="col">Status</th>
              <th scope="col">CPU</th>
              <th scope="col">Memory</th>
              <th scope="col" className="col-seen">
                Last seen
              </th>
            </tr>
          </thead>
          <tbody>
            {byName(nodes.data).map((node) => (
              <NodeRow key={node.name} node={node} asOf={nodes.updatedAt!} />
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

function NodeRow({ node, asOf }: { node: NodeSummary; asOf: Date }) {
  const healthy = node.status === 'Ready'
  return (
    <tr className={healthy ? undefined : 'row-attn'}>
      <td>
        {/* The flex layout goes on an inner div: a <td> that is itself display:flex
            stops behaving like a table cell and breaks the row's borders. */}
        <div className="cell-node">
          <span className="node-name">{node.name}</span>
          {displayRoles(node).map((role) => (
            <span key={role} className="chip tag">
              {role}
            </span>
          ))}
        </div>
      </td>
      <td className="cell-status">
        <span className={`status ${healthy ? '' : 'text-warn'}`}>
          <i className={`dot ${healthy ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
          {statusLabel(node)}
          {node.statusMessage && (
            <IssueIcon
              label={`Why ${node.name} is ${statusLabel(node).toLowerCase()}`}
              message={
                node.statusMessage +
                (node.lastHeartbeat ? ` Last heartbeat ${formatAgo(node.lastHeartbeat, asOf)}.` : '')
              }
              align="start"
            />
          )}
        </span>
      </td>
      <td>
        <Metric
          label={`${node.name} CPU`}
          percent={percentOf(node.cpuUsedCores, node.cpuCores)}
          detail={
            node.cpuUsedCores === null
              ? `${formatCores(node.cpuCores)} cores`
              : `${formatCores(node.cpuUsedCores)} / ${formatCores(node.cpuCores)} cores`
          }
        />
      </td>
      <td>
        <Metric
          label={`${node.name} memory`}
          percent={percentOf(node.memoryUsedBytes, node.memoryBytes)}
          detail={
            node.memoryUsedBytes === null
              ? formatGiB(node.memoryBytes)
              : `${formatGiB(node.memoryUsedBytes).replace(' GiB', '')} / ${formatGiB(node.memoryBytes)}`
          }
        />
      </td>
      {/* A Ready node is checking in right now (its lease is fresh). The Ready
          condition's own heartbeat can lag by minutes, so only show it when it matters. */}
      <td className="col-seen num">
        {healthy ? 'Now' : node.lastHeartbeat ? formatAgo(node.lastHeartbeat, asOf) : 'Unknown'}
      </td>
    </tr>
  )
}

function Metric({ label, percent, detail }: { label: string; percent: number | null; detail: string }) {
  return (
    <div className="metric">
      <span className={`metric-value num ${percent === null ? 'text-faint' : ''}`}>
        {percent === null ? 'n/a' : `${Math.round(percent)}%`}
      </span>
      <Meter label={label} percent={percent} />
      <span className="metric-detail num">{detail}</span>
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
