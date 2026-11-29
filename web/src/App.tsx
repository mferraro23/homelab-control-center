import { useEffect, useState } from 'react'
import { getJson } from './api'
import NodeTable from './components/NodeTable'
import { type NodeSummary } from './types/NodeSummary'
import './App.css'

type Health = { status: string }

function App() {
  // One state pair per request, so a failure in one doesn't hide the other:
  // the API can be up (health OK) while the cluster is unreachable (nodes 502).
  const [health, setHealth] = useState<Health | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [nodes, setNodes] = useState<NodeSummary[] | null>(null)
  const [nodesError, setNodesError] = useState<string | null>(null)

  useEffect(() => {
    // One controller cancels both requests if the component unmounts
    // (and in dev, when StrictMode runs this effect twice).
    const controller = new AbortController()
    const { signal } = controller

    getJson<Health>('/api/health', signal)
      .then(setHealth)
      .catch(reportUnlessAborted(signal, setHealthError))

    getJson<NodeSummary[]>('/api/cluster/nodes', signal)
      .then(setNodes)
      .catch(reportUnlessAborted(signal, setNodesError))

    return () => controller.abort()
  }, [])

  return (
    <main>
      <h1>Homelab Control Center</h1>
      {healthError && <p className="status error">API unreachable: {healthError}</p>}
      {!healthError && !health && <p className="status">Checking API…</p>}
      {health && <p className="status ok">API {health.status}</p>}

      <h2>Cluster nodes</h2>
      {nodesError && <p className="status error">Couldn't load nodes: {nodesError}</p>}
      {!nodesError && !nodes && <p className="status">Loading nodes…</p>}
      {nodes?.length === 0 && <p className="status">The cluster reported no nodes.</p>}
      {nodes && nodes.length > 0 && <NodeTable nodes={nodes} />}
    </main>
  )
}

// A cancelled fetch rejects with an AbortError. That's us cleaning up, not a
// real failure, so don't show it.
function reportUnlessAborted(signal: AbortSignal, setError: (message: string) => void) {
  return (err: unknown) => {
    if (signal.aborted) return
    setError(err instanceof Error ? err.message : String(err))
  }
}

export default App
