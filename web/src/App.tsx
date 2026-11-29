import NodeTable from './components/NodeTable'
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

  return (
    <main>
      <h1>Homelab Control Center</h1>
      {health.error && <p className="status error">API unreachable: {health.error}</p>}
      {!health.error && !health.data && <p className="status">Checking API…</p>}
      {!health.error && health.data && <p className="status ok">API {health.data.status}</p>}

      <h2>Cluster nodes</h2>
      {nodes.error && !nodes.data && (
        <p className="status error">Couldn't load nodes: {nodes.error}</p>
      )}
      {/* After a failed refresh, keep showing the last good data, marked as stale. */}
      {nodes.error && nodes.data && nodes.updatedAt && (
        <p className="status error">
          Couldn't refresh, showing data from {nodes.updatedAt.toLocaleTimeString()}: {nodes.error}
        </p>
      )}
      {!nodes.error && !nodes.data && <p className="status">Loading nodes…</p>}
      {nodes.data?.length === 0 && <p className="status">The cluster reported no nodes.</p>}
      {nodes.data && nodes.data.length > 0 && nodes.updatedAt && (
        <NodeTable nodes={nodes.data} asOf={nodes.updatedAt} />
      )}
      {!nodes.error && nodes.updatedAt && (
        <p className="updated">Updated {nodes.updatedAt.toLocaleTimeString()}</p>
      )}
    </main>
  )
}

export default App
