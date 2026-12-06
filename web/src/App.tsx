import { useEffect, useState } from 'react'
import Sidebar, { type Page } from './components/Sidebar'
import { type Connection, fromSource, type Polled, useLiveSnapshot } from './live'
import { useAuth } from './auth'
import { type NavPage, useSettings } from './settings'
import { useWakeLock } from './useWakeLock'
import ClusterPage from './views/ClusterPage'
import HomePage from './views/HomePage'
import MusicPage from './views/MusicPage'
import PiHolePage from './views/PiHolePage'
import SettingsPage from './views/SettingsPage'
import SportsPage from './views/SportsPage'
import StatusBoard from './views/StatusBoard'
import UptimePage from './views/UptimePage'
import { type UptimeSummary } from './types/Snapshot'
import { type Health } from './views/types'
import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono/300.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import './App.css'
import './pihole.css'
import './sports.css'

function App() {
  const { settings, effectiveLayout, layoutLockedByUrl, update, reset } = useSettings()
  const route = useHashRoute() ?? settings.navOrder[0]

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
  // Monitors hidden on this device are left out everywhere except Uptime settings.
  const uptime = withoutHidden(allUptime, settings.hiddenMonitors)
  const home = fromSource(snapshot.home, connectionError)
  const weather = fromSource(snapshot.weather, connectionError)
  const news = fromSource(snapshot.news, connectionError)
  const sportsNews = fromSource(snapshot.sportsNews, connectionError)
  const wakeLockHeld = useWakeLock(settings.keepAwake)
  const auth = useAuth()
  // Red counts in the sidebar: nodes that aren't Ready, monitors that are down.
  const issues = {
    cluster: nodes.data?.filter((n) => n.status !== 'Ready').length ?? 0,
    uptime: uptime.data?.monitors.filter((m) => m.status === 'down').length ?? 0,
  }

  if (route === 'settings') {
    return (
      <AdminShell
        active="settings"
        navOrder={settings.navOrder}
        onReorder={(navOrder) => update({ navOrder })}
        connection={connection}
        issues={issues}
      >
        <SettingsPage
          settings={settings}
          layoutLockedByUrl={layoutLockedByUrl}
          wakeLockHeld={wakeLockHeld}
          update={update}
          reset={reset}
          auth={auth}
        />
      </AdminShell>
    )
  }

  // The status board is a single screen for the wall; it ignores the other pages.
  if (effectiveLayout === 'board') {
    return (
      <StatusBoard
        health={health}
        nodes={nodes}
        pihole={pihole}
        uptime={uptime}
        allUptime={allUptime}
        home={home}
        weather={weather}
        news={news}
        sportsNews={sportsNews}
        auth={auth}
        settings={settings}
        update={update}
      />
    )
  }

  return (
    <AdminShell
      active={route}
      navOrder={settings.navOrder}
      onReorder={(navOrder) => update({ navOrder })}
      connection={connection}
      issues={issues}
    >
      {route === 'pihole' && <PiHolePage health={health} pihole={pihole} auth={auth} />}
      {route === 'uptime' && (
        <UptimePage
          health={health}
          uptime={uptime}
          allUptime={allUptime}
          hidden={settings.hiddenMonitors}
          update={update}
        />
      )}
      {route === 'home' && <HomePage health={health} home={home} auth={auth} clock={settings.clock} />}
      {route === 'music' && (
        <MusicPage health={health} home={home} auth={auth} settings={settings} update={update} />
      )}
      {route === 'sports' && <SportsPage news={sportsNews} home={home} auth={auth} settings={settings} update={update} />}
      {route === 'cluster' && <ClusterPage health={health} nodes={nodes} />}
    </AdminShell>
  )
}

function AdminShell({
  active,
  navOrder,
  onReorder,
  connection,
  issues,
  children,
}: {
  active: Page
  navOrder: NavPage[]
  onReorder: (order: NavPage[]) => void
  connection: Connection
  issues: Partial<Record<NavPage, number>>
  children: React.ReactNode
}) {
  return (
    <div className="shell">
      <Sidebar active={active} order={navOrder} onReorder={onReorder} connection={connection} issues={issues} />
      <main className="content">
        {/* The rounded "board" every page sits on (design B). */}
        <div className="surface" key={active}>
          {children}
        </div>
      </main>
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
  '#/cluster': 'cluster',
  '#/pihole': 'pihole',
  '#/uptime': 'uptime',
  '#/home': 'home',
  '#/music': 'music',
  '#/sports': 'sports',
  '#/sports/setup': 'sports', // the Sports page's Setup view
  '#/sports/teams': 'sports', // its old address
}

// A handful of pages don't need a router library: the part of the URL after "#"
// picks the page, and the browser's back button works for free. No page in the
// address ("/" or "#/") means the first one in this device's sidebar order.
function useHashRoute(): Page | null {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  return ROUTES[hash] ?? null
}

export default App
