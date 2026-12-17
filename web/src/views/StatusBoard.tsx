import { type Auth } from '../auth'
import BoardNews from '../components/BoardNews'
import BoardSports from '../components/BoardSports'
import { DeviceExtras, SunLightsSettings } from '../components/HomeSettings'
import MonitorSettings from '../components/MonitorSettings'
import MusicSettings from '../components/MusicSettings'
import PageSettings from '../components/PageSettings'
import BoardWeather from '../components/BoardWeather'
import Clock from '../components/Clock'
import NightScreen from '../components/NightScreen'
import { BrandMark, NavIcon, type Page } from '../components/Sidebar'
import { MusicAssistantSettings, MusicAssistantStatus } from '../components/MusicAssistantControls'
import MusicAssistantFrame from '../components/MusicAssistantFrame'
import NowPlaying from '../components/NowPlaying'
import PiHoleOverview from '../components/pihole/PiHoleOverview'
import RoomGrid from '../components/RoomGrid'
import { SunSchedule } from '../components/SunLights'
import Automations from '../components/Automations'
import { SourceMessage } from '../components/SourceStatus'
import UptimeList from '../components/UptimeList'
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
import { formatAgo } from '../format'
import { useNightMode } from '../night'
import { automationsFrom, musicPlayers, pickPlayer, roomsFrom } from '../home'
import { type BoardTab, type Settings } from '../settings'
import { type NodeSummary } from '../types/NodeSummary'
import { type Polled } from '../live'
import { serviceAlerts } from '../services'
import {
  type HomeSummary,
  type NewsSummary,
  type PiHoleSummary,
  type UptimeSummary,
  type WeatherSummary,
} from '../types/Snapshot'
import { ApiState, NodeCard, NodesState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  nodes: Polled<NodeSummary[]>
  pihole: Polled<PiHoleSummary>
  uptime: Polled<UptimeSummary>
  allUptime: Polled<UptimeSummary> // including monitors hidden on this device, for Uptime settings
  home: Polled<HomeSummary>
  weather: Polled<WeatherSummary>
  news: Polled<NewsSummary>
  sportsNews: Polled<NewsSummary>
  auth: Auth
  settings: Settings
  update: (changes: Partial<Settings>) => void
}

// icon: which of the sidebar's page icons the tab shows.
const TABS: { tab: BoardTab; label: string; icon: Page }[] = [
  { tab: 'home', label: 'Home', icon: 'home' },
  { tab: 'music', label: 'Music', icon: 'music' },
  { tab: 'sports', label: 'Sports', icon: 'sports' },
  { tab: 'nodes', label: 'Nodes', icon: 'cluster' },
  { tab: 'pihole', label: 'Pi-hole', icon: 'pihole' },
  { tab: 'uptime', label: 'Uptime', icon: 'uptime' },
]

const pct = (value: number | null) => (value === null ? 'n/a' : `${value.toFixed(1)}%`)

// Layout C: for a wall-mounted tablet. The left column is readable from across
// the room (clock, totals, what needs attention). The right has big tabs: Home
// (lights by room), Music (now playing + Music Assistant), Sports (games, with links
// to cast), Nodes, Pi-hole and Uptime. The tablet remembers
// which tab it was on. Switches and playback need the same sign-in as elsewhere
// (Settings → Controls), once per device.
function StatusBoard({ health, nodes, pihole, uptime, allUptime, home, weather, news, sportsNews, auth, settings, update }: Props) {
  const clock = settings.clock
  const tab = settings.boardTab
  const canControl = auth.controlsEnabled && auth.signedIn
  const rooms = roomsFrom(home.data?.entities ?? [])
  const automations = automationsFrom(home.data?.entities ?? [])
  const lightsOn = rooms.reduce((sum, room) => sum + room.onCount, 0)
  const lightsTotal = rooms.reduce((sum, room) => sum + room.devices.length, 0)
  const players = musicPlayers(home.data?.entities ?? [])
  const player = pickPlayer(players, settings.musicPlayer)
  const nowPlaying = players.find((p) => p.state === 'playing')
  const list = byName(nodes.data ?? [])
  const attention = list.filter((node) => node.status !== 'Ready')
  // While the live connection is down, every source has the same error; the
  // "API unreachable" alert already says it, so don't repeat it per source.
  const alerts = health.error ? [] : serviceAlerts(pihole, uptime, home)
  const monitors = uptime.data?.monitors ?? []
  const upCount = monitors.filter((m) => m.status === 'up').length
  // Whose "updated" time the tab bar shows: the source this tab is about.
  const tabSource: Polled<unknown> =
    tab === 'nodes' ? nodes : tab === 'pihole' ? pihole : tab === 'uptime' ? uptime : home
  const nightMode = useNightMode({ enabled: settings.nightMode, start: settings.nightStart, end: settings.nightEnd })
  const attentionCount =
    attention.length + alerts.length + (health.error ? 1 : 0) + (!health.error && nodes.error && nodes.data ? 1 : 0)

  if (nightMode.night) {
    return (
      <NightScreen clock={clock} weather={weather.data} attention={attentionCount} onWake={nightMode.wake} />
    )
  }

  return (
    // While peeking at night, any touch keeps the board up a little longer.
    <div className="board" onPointerDown={nightMode.peeking ? nightMode.wake : undefined}>
      <aside className="board-side">
        <div className="board-brand">
          <BrandMark />
          <span className="brand-text">
            <span className="brand-name">Homelab Control</span>
            <span className="brand-host">{window.location.hostname}</span>
          </span>
        </div>
        {/* Clock and weather beside the totals when the column is wide enough (see
            .board-top in App.css); stacked when it isn't. */}
        <div className="board-top">
          <div className="board-now">
            <Clock format={clock} />
            {weather.data && <BoardWeather weather={weather.data} />}
          </div>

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
            {pihole.configured && (
              <div>
                <dt>Ads blocked</dt>
                <dd className="mono">
                  {pihole.data ? (pihole.data.blockingEnabled ? pct(pihole.data.percentBlocked) : 'off') : 'n/a'}
                </dd>
              </div>
            )}
            {home.configured && lightsTotal > 0 && (
              <div>
                <dt>Devices on</dt>
                <dd className="mono">
                  {lightsOn} / {lightsTotal}
                </dd>
              </div>
            )}
            {nowPlaying?.media?.title && (
              <div>
                <dt>Playing</dt>
                <dd className="board-playing">{nowPlaying.media.title}</dd>
              </div>
            )}
            {uptime.configured && (
              <div>
                <dt>Services up</dt>
                <dd className="mono">
                  {uptime.data ? `${monitors.filter((m) => m.status === 'up').length} / ${monitors.length}` : 'n/a'}
                </dd>
              </div>
            )}
          </dl>
        </div>

        {/* Alerts only take room when there are some; the all-clear sits by Settings. */}
        {attentionCount > 0 && (
          <section className="attention" aria-labelledby="attention-heading">
            <h2 id="attention-heading" className="eyebrow">
              Needs attention
            </h2>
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
            {alerts.map((alert) => (
              <div key={alert.key} className="alert">
                <b>{alert.title}</b> {alert.problem}
                <span>{alert.detail}</span>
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
        )}

        {/* On the Sports tab the left column shows sports headlines instead of tech news. */}
        {tab === 'sports'
          ? sportsNews.data && sportsNews.data.items.length > 0 && <BoardNews items={sportsNews.data.items} title="Sports news" />
          : news.data && news.data.items.length > 0 && <BoardNews items={news.data.items} />}

        <div className="board-foot">
          <a className="board-settings" href="#/settings">
            <NavIcon page="settings" />
            Settings
          </a>
          {attentionCount === 0 && !nodes.error && (
            <p className="all-clear">
              <i className="dot dot-ok" aria-hidden="true" />
              <span className="all-clear-long">Nothing needs attention</span>
              <span className="all-clear-short">All clear</span>
            </p>
          )}
        </div>
      </aside>

      {/* On the Music tab the page is exactly one screen tall, and Music Assistant
          takes whatever height is left, so nothing scrolls but Music Assistant itself. */}
      <main className={`board-main ${tab === 'music' ? 'board-main-fill' : ''}`}>
        <nav className="board-tabs" aria-label="Board">
          {TABS.map(({ tab: t, label, icon }) => (
            <button
              key={t}
              type="button"
              className="board-tab"
              aria-current={tab === t ? 'page' : undefined}
              onClick={() => update({ boardTab: t })}
            >
              <NavIcon page={icon} />
              {label}
            </button>
          ))}
          {auth.checked && auth.controlsEnabled && !auth.signedIn && (tab === 'home' || tab === 'music' || tab === 'pihole') && (
            <a className="board-signin" href="#/settings">
              Sign in to use the controls
            </a>
          )}
          {/* Small, in the top corner: when this tab's data last came in. */}
          <span className="board-tabs-meta">
            {tab === 'uptime' && monitors.length > 0 && (
              <span className={upCount < monitors.length ? 'text-warn' : undefined}>
                {upCount} of {monitors.length} up ·{' '}
              </span>
            )}
            <BoardUpdated source={tabSource} />
          </span>
        </nav>

        {tab === 'home' && (
          <>
            <SourceMessage name="Home Assistant" source={home} />
            {home.updatedAt && (
              <div className="board-toolbar">
                <Automations automations={automations} canControl={canControl} onSignedOut={auth.refresh} />
                {home.data?.sun && <SunSchedule sun={home.data.sun} clock={clock} />}
              </div>
            )}
            {rooms.length > 0 && <RoomGrid rooms={rooms} canControl={canControl} onSignedOut={auth.refresh} />}
          </>
        )}

        {tab === 'music' && (
          <>
            <SourceMessage name="Home Assistant" source={home} />
            {player ? (
              <>
                <NowPlaying
                  player={player}
                  players={players}
                  onSelect={(entityId) => update({ musicPlayer: entityId })}
                  canControl={canControl}
                  showSignInHint={false}
                  onSignedOut={auth.refresh}
                />
                <MusicAssistantFrame
                  url={settings.musicAssistantUrl}
                  compact
                  status={home.data?.musicAssistant && <MusicAssistantStatus ma={home.data.musicAssistant} auth={auth} />}
                />
              </>
            ) : (
              home.data && <p className="empty">No Music Assistant players.</p>
            )}
          </>
        )}

        {tab === 'sports' && <BoardSports settings={settings} update={update} />}
        {tab === 'pihole' && <BoardPiHole pihole={pihole} auth={auth} />}
        {tab === 'uptime' && <BoardUptime uptime={uptime} />}

        {tab === 'nodes' && (
        <>
        <NodesState nodes={nodes} />

        {list.length > 0 && nodes.updatedAt && (
          <div className="node-cards board-node-cards">
            {list.map((node) => (
              <NodeCard key={node.name} node={node} asOf={nodes.updatedAt!} />
            ))}
          </div>
        )}
        </>
        )}

        {/* Every tab ends with the same row, level with Settings on the left: the
            tab's own settings (the board can't open the other pages) and the moon. */}
        <div className="board-main-foot">
          {tab === 'home' && home.data && (
            <PageSettings title="Home settings">
              <SunLightsSettings home={home} auth={auth} clock={clock} />
              <DeviceExtras home={home} auth={auth} />
            </PageSettings>
          )}
          {/* Always there, like on the Music page: the address may be why nothing shows. */}
          {tab === 'music' && (
            <PageSettings title="Music settings">
              <MusicSettings url={settings.musicAssistantUrl} update={update} />
              <MusicAssistantSettings home={home} auth={auth} />
            </PageSettings>
          )}
          {tab === 'uptime' && (
            <PageSettings
              title={settings.hiddenMonitors.length > 0 ? `Uptime settings · ${settings.hiddenMonitors.length} hidden` : 'Uptime settings'}
            >
              <MonitorSettings uptime={allUptime} hidden={settings.hiddenMonitors} update={update} />
            </PageSettings>
          )}
          <button
            type="button"
            className="board-night-button"
            onClick={nightMode.sleepNow}
            aria-label="Night mode now"
            title="Night mode now (tap the screen to end it)"
          >
            <MoonIcon />
          </button>
        </div>
      </main>
    </div>
  )
}

// Pi-hole tab: the same controls and charts as the desktop Pi-hole page, a size up.
function BoardPiHole({ pihole, auth }: { pihole: Polled<PiHoleSummary>; auth: Auth }) {
  return (
    <section className="section-pihole">
      <SourceMessage name="Pi-hole" source={pihole} />
      {!pihole.configured && <p className="empty">Pi-hole isn't set up on the API.</p>}
      <PiHoleOverview
        pihole={pihole}
        canControl={auth.controlsEnabled && auth.signedIn}
        controlsEnabled={auth.controlsEnabled}
        onSignedOut={auth.refresh}
        variant="board"
      />
    </section>
  )
}

// Uptime tab: every Uptime Kuma monitor as a row with its recent checks and
// response times. A down monitor turns orange and says why.
// The "N of M up" count and the update time are in the tab bar; its settings are
// in the footer row.
function BoardUptime({ uptime }: { uptime: Polled<UptimeSummary> }) {
  const monitors = uptime.data?.monitors ?? []
  return (
    <section className="section-uptime">
      <SourceMessage name="Uptime Kuma" source={uptime} />
      {!uptime.configured && <p className="empty">Uptime Kuma isn't set up on the API.</p>}
      {uptime.data && monitors.length === 0 && (
        <p className="empty">No monitors to show. Add some to the Kuma status page, or unhide them under Uptime settings below.</p>
      )}
      {monitors.length > 0 && <UptimeList monitors={monitors} asOf={uptime.updatedAt} />}
    </section>
  )
}

// "updated 4:42:10 PM", or "stale since …" in orange when the latest poll failed.
function BoardUpdated({ source }: { source: Polled<unknown> }) {
  if (!source.updatedAt) return null
  return (
    <span className={`mono ${source.error ? 'text-warn' : 'text-faint'}`}>
      {source.error ? 'stale since' : 'updated'} {source.updatedAt.toLocaleTimeString()}
    </span>
  )
}

function MoonIcon() {
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
  )
}

export default StatusBoard
