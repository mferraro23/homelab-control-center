import { useEffect, useState } from 'react'
import Sidebar from './components/Sidebar'
import { useSettings } from './settings'
import { type NodeSummary } from './types/NodeSummary'
import { usePolledJson } from './usePolledJson'
import { useWakeLock } from './useWakeLock'
import ClusterPage from './views/ClusterPage'
import SettingsPage from './views/SettingsPage'
import StatusBoard from './views/StatusBoard'
import { type Health } from './views/types'
import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono/300.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import './App.css'

function App() {
  const { settings, effectiveLayout, layoutLockedByUrl, update, reset } = useSettings()
  const route = useHashRoute()

  // Polling lives here, above the views, so switching pages or layouts keeps
  // the data instead of starting from "Loading…" again.
  const pollMs = settings.refreshSeconds * 1000
  const health = usePolledJson<Health>('/api/health', pollMs)
  const nodes = usePolledJson<NodeSummary[]>('/api/cluster/nodes', pollMs)
  const wakeLockHeld = useWakeLock(settings.keepAwake)

  if (route === 'settings') {
    return (
      <AdminShell active="settings">
        <SettingsPage
          settings={settings}
          layoutLockedByUrl={layoutLockedByUrl}
          wakeLockHeld={wakeLockHeld}
          update={update}
          reset={reset}
        />
      </AdminShell>
    )
  }

  if (effectiveLayout === 'board') {
    return <StatusBoard health={health} nodes={nodes} clock={settings.clock} />
  }

  return (
    <AdminShell active="cluster">
      <ClusterPage health={health} nodes={nodes} />
    </AdminShell>
  )
}

function AdminShell({ active, children }: { active: 'cluster' | 'settings'; children: React.ReactNode }) {
  return (
    <div className="shell">
      <Sidebar active={active} />
      <main className="content">{children}</main>
    </div>
  )
}

// Two pages don't need a router library: the part of the URL after "#" picks
// the page, and the browser's back button works for free.
function useHashRoute(): 'cluster' | 'settings' {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  return hash === '#/settings' ? 'settings' : 'cluster'
}

export default App
