import IssueIcon from './components/IssueIcon'
import NodeGrid from './components/NodeGrid'
import { type NodeSummary } from './types/NodeSummary'
import { usePolledJson } from './usePolledJson'
import './App.css'

type Health = { status: string }

// How often to refresh. 10 s is "live enough" for a homelab: a node is marked
// Unknown about 40 s after it stops checking in, so you'll see it within a poll.
const POLL_MS = 10_000

function App() {
  // Each request is polled and tracked separately, so a failure in one doesn't
  // hide the other: the API can be up (health OK) while the cluster is unreachable.
  const health = usePolledJson<Health>('/api/health', POLL_MS)
  const nodes = usePolledJson<NodeSummary[]>('/api/cluster/nodes', POLL_MS)

  const readyCount = nodes.data?.filter((node) => node.status === 'Ready').length ?? 0

  return (
    <main className="page">
      <header className="page-header">
        <h1>Homelab Control Center</h1>
        <ApiStatus health={health.data} error={health.error} />
      </header>

      <section aria-labelledby="nodes-heading">
        <div className="section-header">
          <h2 id="nodes-heading">Cluster nodes</h2>
          {nodes.data && nodes.updatedAt && (
            <span className="section-meta">
              <span>
                {readyCount} of {nodes.data.length} ready
              </span>
              <span aria-hidden="true">·</span>
              {/* After a failed refresh, keep the last good data on screen, marked as stale. */}
              <span className={nodes.error ? 'stale' : undefined}>
                {nodes.error ? 'Stale since ' : 'Updated '}
                {nodes.updatedAt.toLocaleTimeString()}
              </span>
              {nodes.error && (
                <IssueIcon
                  label="Why the node data is stale"
                  message={`Couldn't refresh: ${nodes.error}`}
                />
              )}
            </span>
          )}
        </div>

        {!nodes.data && nodes.error && (
          <p className="placeholder">
            Nodes unavailable
            <IssueIcon label="Why nodes are unavailable" message={nodes.error} align="center" />
          </p>
        )}
        {!nodes.data && !nodes.error && <p className="placeholder">Loading nodes…</p>}
        {nodes.data?.length === 0 && <p className="placeholder">The cluster reported no nodes.</p>}
        {nodes.data && nodes.data.length > 0 && nodes.updatedAt && (
          <NodeGrid nodes={nodes.data} asOf={nodes.updatedAt} />
        )}
      </section>
    </main>
  )
}

// The API's own health, as a pill in the header: green when OK, orange with
// a "!" (click for the reason) when unreachable, grey while checking.
function ApiStatus({ health, error }: { health: Health | null; error: string | null }) {
  if (error) {
    return (
      <span className="pill pill-warn">
        <span className="dot" aria-hidden="true" />
        API unreachable
        <IssueIcon label="Why the API is unreachable" message={error} />
      </span>
    )
  }
  if (!health) {
    return (
      <span className="pill">
        <span className="dot" aria-hidden="true" />
        Checking API…
      </span>
    )
  }
  return (
    <span className="pill pill-ok">
      <span className="dot" aria-hidden="true" />
      API {health.status}
    </span>
  )
}

export default App
