import { useEffect, useState } from 'react'
import Sidebar, { type Page } from './components/Sidebar'
import { fromSource, type Polled, useLiveSnapshot } from './live'
import { useAuth } from './auth'
import { useSettings } from './settings'
import { useWakeLock } from './useWakeLock'
import ClusterPage from './views/ClusterPage'
import HomePage from './views/HomePage'
import MusicPage from './views/MusicPage'
import PiHolePage from './views/PiHolePage'
import SettingsPage from './views/SettingsPage'
import StatusBoard from './views/StatusBoard'
import UptimePage from './views/UptimePage'
import { type UptimeSummary } from './types/Snapshot'
import { type Health } from './views/types'
import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono/300.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import './App.css'

function App() {
  const { settings, effectiveLayout, layoutLockedByUrl, update, reset } = useSettings()
  const route = useHashRoute()

  // The live connection lives here, above the views, so switching pages or
  // layouts keeps the data instead of starting from "Loading…" again.
  const { snapshot, connection, error } = useLiveSnapshot()
  const connectionError = connection === 'connected' ? null : error
  const health: Polled<Health> = {
    data: connection === 'connected' ? { status: 'OK' } : null,
    error: connectionError,
    updatedAt: null,
    configured: true,
  }
  const nodes = fromSource(snapshot.cluster, connectionError)
  const pihole = fromSource(snapshot.pihole, connectionError)
  const allUptime = fromSource(snapshot.uptime, connectionError)
  // Monitors hidden in Settings are left out everywhere except the Settings page.
  const uptime = withoutHidden(allUptime, settings.hiddenMonitors)
  const home = fromSource(snapshot.home, connectionError)
  const wakeLockHeld = useWakeLock(settings.keepAwake)
  const auth = useAuth()

  if (route === 'settings') {
    return (
      <AdminShell active="settings">
        <SettingsPage
          settings={settings}
          layoutLockedByUrl={layoutLockedByUrl}
          wakeLockHeld={wakeLockHeld}
          update={update}
          reset={reset}
          uptime={allUptime}
          auth={auth}
          home={home}
        />
      </AdminShell>
    )
  }

  // The status board is a single screen for the wall; it ignores the other pages.
  if (effectiveLayout === 'board') {
    return (
      <StatusBoard health={health} nodes={nodes} pihole={pihole} uptime={uptime} home={home} clock={settings.clock} />
    )
  }

  return (
    <AdminShell active={route}>
      {route === 'pihole' && <PiHolePage health={health} pihole={pihole} />}
      {route === 'uptime' && (
        <UptimePage
          health={health}
          uptime={uptime}
          hiddenCount={(allUptime.data?.monitors.length ?? 0) - (uptime.data?.monitors.length ?? 0)}
        />
      )}
      {route === 'home' && <HomePage health={health} home={home} auth={auth} />}
      {route === 'music' && (
        <MusicPage health={health} home={home} auth={auth} settings={settings} update={update} />
      )}
      {route === 'cluster' && <ClusterPage health={health} nodes={nodes} />}
    </AdminShell>
  )
}

function AdminShell({ active, children }: { active: Page; children: React.ReactNode }) {
  return (
    <div className="shell">
      <Sidebar active={active} />
      <main className="content">{children}</main>
    </div>
  )
}

function withoutHidden(uptime: Polled<UptimeSummary>, hidden: number[]): Polled<UptimeSummary> {
  if (!uptime.data || hidden.length === 0) return uptime
  return {
    ...uptime,
    data: { ...uptime.data, monitors: uptime.data.monitors.filter((m) => !hidden.includes(m.id)) },
  }
}

const ROUTES: Record<string, Page> = {
  '#/settings': 'settings',
  '#/pihole': 'pihole',
  '#/uptime': 'uptime',
  '#/home': 'home',
  '#/music': 'music',
}

// A handful of pages don't need a router library: the part of the URL after "#"
// picks the page, and the browser's back button works for free.
function useHashRoute(): Page {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  return ROUTES[hash] ?? 'cluster'
}

export default App
