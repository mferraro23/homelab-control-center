import Clock from '../components/Clock'
import IssueIcon from '../components/IssueIcon'
import Meter from '../components/Meter'
import {
  clusterUsage,
  cpuTotal,
  cpuUsed,
  memoryTotal,
  memoryUsed,
  byName,
  readyCount,
  statusLabel,
} from '../cluster'
import { formatAgo, formatCores, percentOf } from '../format'
import { type NodeSummary } from '../types/NodeSummary'
import { type Polled } from '../usePolledJson'
import { ApiState, NodesState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  nodes: Polled<NodeSummary[]>
  clock: '12h' | '24h'
}

const GIB = 1024 ** 3
const gib = (bytes: number) => (bytes / GIB).toFixed(1)
const pct = (value: number | null) => (value === null ? 'n/a' : `${value.toFixed(1)}%`)

// Layout C: for a wall-mounted tablet. The left column is readable from across
// the room (clock, totals, what needs attention); the right has the detail.
function StatusBoard({ health, nodes, clock }: Props) {
  const list = byName(nodes.data ?? [])
  const attention = list.filter((node) => node.status !== 'Ready')

  return (
    <div className="board">
      <aside className="board-side">
        <div className="eyebrow">Homelab Control Center</div>
        <Clock format={clock} />

        <dl className="facts">
          <div>
            <dt>API</dt>
            <dd>
              <ApiState health={health} short />
            </dd>
          </div>
          <div>
            <dt>Nodes ready</dt>
            <dd className="mono">{nodes.data ? `${readyCount(list)} / ${list.length}` : 'n/a'}</dd>
          </div>
          <div>
            <dt>Cluster CPU</dt>
            <dd className="mono">{pct(clusterUsage(list, cpuUsed, cpuTotal))}</dd>
          </div>
          <div>
            <dt>Cluster memory</dt>
            <dd className="mono">{pct(clusterUsage(list, memoryUsed, memoryTotal))}</dd>
          </div>
        </dl>

        <section className="attention" aria-labelledby="attention-heading">
          <h2 id="attention-heading" className="eyebrow">
            Needs attention
          </h2>
          {attention.length === 0 && !nodes.error && !health.error && (
            <p className="all-clear">
              <i className="dot dot-ok" aria-hidden="true" />
              Nothing right now
            </p>
          )}
          {/* Written out in full here, unlike the "!" elsewhere: on a wall display
              nobody is going to tap it, so the reason has to be visible. */}
          {attention.map((node) => (
            <div key={node.name} className="alert">
              <b>{node.name}</b> {statusLabel(node).toLowerCase()}
              <span>
                {node.statusMessage ?? 'No details from Kubernetes.'}
                {node.lastHeartbeat && nodes.updatedAt && ` · ${formatAgo(node.lastHeartbeat, nodes.updatedAt)}`}
              </span>
            </div>
          ))}
          {health.error && (
            <div className="alert">
              <b>API</b> unreachable<span>{health.error}</span>
            </div>
          )}
          {!health.error && nodes.error && nodes.data && (
            <div className="alert">
              <b>Node data</b> is stale<span>{nodes.error}</span>
            </div>
          )}
        </section>

        <a className="board-settings" href="#/settings">
          Settings
        </a>
      </aside>

      <main className="board-main">
        <div className="board-head">
          <h1>Nodes</h1>
          {nodes.updatedAt && (
            <span className={`mono ${nodes.error ? 'text-warn' : 'text-faint'}`}>
              {nodes.error ? 'stale since' : 'updated'} {nodes.updatedAt.toLocaleTimeString()}
            </span>
          )}
        </div>

        <NodesState nodes={nodes} />

        {list.length > 0 && (
          <div className="board-rows" role="table" aria-label="Nodes">
            <div className="board-row board-row-head" role="row">
              <span role="columnheader">Node</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">CPU</span>
              <span role="columnheader">Memory</span>
            </div>
            {list.map((node) => (
              <BoardRow key={node.name} node={node} asOf={nodes.updatedAt} />
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

function BoardRow({ node, asOf }: { node: NodeSummary; asOf: Date | null }) {
  const healthy = node.status === 'Ready'
  const cpu = percentOf(node.cpuUsedCores, node.cpuCores)
  const memory = percentOf(node.memoryUsedBytes, node.memoryBytes)

  return (
    <div className="board-row" role="row">
      <span className="board-node mono" role="cell">
        {node.name}
      </span>
      <span className={`status ${healthy ? '' : 'text-warn'}`} role="cell">
        <i className={`dot ${healthy ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
        {statusLabel(node)}
        {node.statusMessage && (
          <IssueIcon
            label={`Why ${node.name} is ${statusLabel(node).toLowerCase()}`}
            message={
              node.statusMessage +
              (node.lastHeartbeat && asOf ? ` Last heartbeat ${formatAgo(node.lastHeartbeat, asOf)}.` : '')
            }
          />
        )}
      </span>
      <BoardMetric
        label={`${node.name} CPU`}
        percent={cpu}
        detail={node.cpuUsedCores === null ? null : `${formatCores(node.cpuUsedCores)}/${formatCores(node.cpuCores)}`}
      />
      <BoardMetric
        label={`${node.name} memory`}
        percent={memory}
        detail={node.memoryUsedBytes === null ? null : `${gib(node.memoryUsedBytes)}/${gib(node.memoryBytes)}G`}
      />
    </div>
  )
}

function BoardMetric({ label, percent, detail }: { label: string; percent: number | null; detail: string | null }) {
  if (percent === null) {
    return (
      <span className="board-metric mono text-faint" role="cell">
        n/a
      </span>
    )
  }
  return (
    <span className="board-metric" role="cell">
      <span className="board-metric-top mono">
        <span>{Math.round(percent)}%</span>
        <span className="text-faint">{detail}</span>
      </span>
      <Meter label={label} percent={percent} />
    </span>
  )
}

export default StatusBoard
