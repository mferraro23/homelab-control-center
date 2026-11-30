import { type Auth } from '../auth'
import Clock from '../components/Clock'
import IssueIcon from '../components/IssueIcon'
import MusicAssistantFrame from '../components/MusicAssistantFrame'
import Meter from '../components/Meter'
import NowPlaying from '../components/NowPlaying'
import PiHoleOverview from '../components/pihole/PiHoleOverview'
import RoomGrid from '../components/RoomGrid'
import { SourceMessage } from '../components/SourceStatus'
import Sparkline from '../components/Sparkline'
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
import { musicPlayers, pickPlayer, roomsFrom } from '../home'
import { type BoardTab, type Settings } from '../settings'
import { type NodeSummary } from '../types/NodeSummary'
import { type Polled } from '../live'
import { monitorLabel, needsAttention, serviceAlerts } from '../services'
import { type HomeSummary, type PiHoleSummary, type UptimeSummary } from '../types/Snapshot'
import { ApiState, NodesState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  nodes: Polled<NodeSummary[]>
  pihole: Polled<PiHoleSummary>
  uptime: Polled<UptimeSummary>
  home: Polled<HomeSummary>
  auth: Auth
  settings: Settings
  update: (changes: Partial<Settings>) => void
}

const TABS: { tab: BoardTab; label: string }[] = [
  { tab: 'home', label: 'Home' },
  { tab: 'music', label: 'Music' },
  { tab: 'nodes', label: 'Nodes' },
  { tab: 'pihole', label: 'Pi-hole' },
  { tab: 'uptime', label: 'Uptime' },
]

const GIB = 1024 ** 3
const gib = (bytes: number) => (bytes / GIB).toFixed(1)
const pct = (value: number | null) => (value === null ? 'n/a' : `${value.toFixed(1)}%`)

// Layout C: for a wall-mounted tablet. The left column is readable from across
// the room (clock, totals, what needs attention). The right has big tabs: Home
// (lights by room), Music (now playing + Music Assistant), Nodes, Pi-hole and Uptime. The tablet remembers
// which tab it was on. Switches and playback need the same sign-in as elsewhere
// (Settings → Controls), once per device.
function StatusBoard({ health, nodes, pihole, uptime, home, auth, settings, update }: Props) {
  const clock = settings.clock
  const tab = settings.boardTab
  const canControl = auth.controlsEnabled && auth.signedIn
  const rooms = roomsFrom(home.data?.entities ?? [])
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

        <section className="attention" aria-labelledby="attention-heading">
          <h2 id="attention-heading" className="eyebrow">
            Needs attention
          </h2>
          {attention.length === 0 && alerts.length === 0 && !nodes.error && !health.error && (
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

        <a className="board-settings" href="#/settings">
          Settings
        </a>
      </aside>

      {/* On the Music tab the page is exactly one screen tall, and Music Assistant
          takes whatever height is left, so nothing scrolls but Music Assistant itself. */}
      <main className={`board-main ${tab === 'music' ? 'board-main-fill' : ''}`}>
        <nav className="board-tabs" aria-label="Board">
          {TABS.map(({ tab: t, label }) => (
            <button
              key={t}
              type="button"
              className="board-tab"
              aria-current={tab === t ? 'page' : undefined}
              onClick={() => update({ boardTab: t })}
            >
              {label}
            </button>
          ))}
          {auth.checked && auth.controlsEnabled && !auth.signedIn && (tab === 'home' || tab === 'music' || tab === 'pihole') && (
            <a className="board-signin" href="#/settings">
              Sign in to use the controls
            </a>
          )}
        </nav>

        {tab === 'home' && (
          <>
            <SourceMessage name="Home Assistant" source={home} />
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
                <MusicAssistantFrame url={settings.musicAssistantUrl} compact />
              </>
            ) : (
              home.data && <p className="empty">No Music Assistant players.</p>
            )}
          </>
        )}

        {tab === 'pihole' && <BoardPiHole pihole={pihole} auth={auth} />}
        {tab === 'uptime' && <BoardUptime uptime={uptime} />}

        {tab === 'nodes' && (
        <>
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
        </>
        )}
      </main>
    </div>
  )
}

// Pi-hole tab: the same controls and charts as the desktop Pi-hole page, a size up.
function BoardPiHole({ pihole, auth }: { pihole: Polled<PiHoleSummary>; auth: Auth }) {
  return (
    <section className="section-pihole">
      <div className="board-head">
        <h1>Pi-hole</h1>
        <BoardUpdated source={pihole} />
      </div>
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

// Uptime tab: every Uptime Kuma monitor as a tile with a response-time sparkline,
// readable from across the room. A down monitor turns its tile orange.
function BoardUptime({ uptime }: { uptime: Polled<UptimeSummary> }) {
  const monitors = uptime.data?.monitors ?? []
  const up = monitors.filter((m) => m.status === 'up').length
  return (
    <section className="section-uptime">
      <div className="board-head">
        <div className="board-head-title">
          <h1>Uptime</h1>
          {monitors.length > 0 && (
            <span className={`chip num ${up < monitors.length ? 'text-warn' : ''}`}>
              {up} of {monitors.length} up
            </span>
          )}
        </div>
        <BoardUpdated source={uptime} />
      </div>
      <SourceMessage name="Uptime Kuma" source={uptime} />
      {!uptime.configured && <p className="empty">Uptime Kuma isn't set up on the API.</p>}
      {uptime.data && monitors.length === 0 && (
        <p className="empty">No monitors to show. Add some to the Kuma status page, or unhide them in Settings.</p>
      )}
      <div className="board-tiles uptime-tiles">
        {monitors.map((monitor) => {
          const bad = needsAttention(monitor)
          return (
            <div key={monitor.id} className={`board-tile uptime-tile ${bad ? 'board-tile-attn' : ''} is-${monitor.status}`}>
              <span className="board-tile-label">{monitor.name}</span>
              <span className={`status ${bad ? 'text-warn' : ''}`}>
                <i className={`dot ${monitor.status === 'up' ? 'dot-ok dot-pulse' : bad ? 'dot-warn' : ''}`} aria-hidden="true" />
                {monitorLabel(monitor)}
                {monitor.pingMs !== null && <span className="mono text-faint"> · {monitor.pingMs} ms</span>}
              </span>
              {bad && monitor.message && <span className="uptime-why">{monitor.message}</span>}
              <Sparkline beats={monitor.recent ?? []} label={`${monitor.name} response times`} />
              {monitor.uptime24h !== null && (
                <span className="uptime-24h mono">{(monitor.uptime24h * 100).toFixed(monitor.uptime24h >= 0.9995 ? 0 : 1)}% · 24 h</span>
              )}
            </div>
          )
        })}
      </div>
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
