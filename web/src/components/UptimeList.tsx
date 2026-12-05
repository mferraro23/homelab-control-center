import { formatAgo } from '../format'
import { monitorLabel, needsAttention } from '../services'
import { type UptimeBeat, type UptimeMonitor } from '../types/Snapshot'
import Sparkline from './Sparkline'

type Props = {
  monitors: UptimeMonitor[]
  asOf: Date | null
  detailed?: boolean // the desktop page also says when each was last checked
}

// Uptime Kuma's monitors as one row each: status, the last checks as little bars,
// the response-time line, ping and 24 h uptime. A down monitor turns orange and
// says why. Used by the Uptime page and the board's Uptime tab.
function UptimeList({ monitors, asOf, detailed = false }: Props) {
  const severalGroups = new Set(monitors.map((m) => m.group)).size > 1
  return (
    <div className="uptime-list" role="table" aria-label="Monitors">
      <div className="uptime-row uptime-row-head" role="row">
        <span role="columnheader">Service</span>
        <span role="columnheader">Recent checks</span>
        <span role="columnheader">Response</span>
        <span role="columnheader" className="uptime-num">
          Ping
        </span>
        <span role="columnheader" className="uptime-num">
          24 h
        </span>
      </div>
      {monitors.map((monitor) => (
        <Row key={monitor.id} monitor={monitor} asOf={asOf} detailed={detailed} showGroup={severalGroups} />
      ))}
    </div>
  )
}

function Row({ monitor, asOf, detailed, showGroup }: { monitor: UptimeMonitor; asOf: Date | null; detailed: boolean; showGroup: boolean }) {
  const bad = needsAttention(monitor)
  const uptime = monitor.uptime24h
  const checked = detailed && monitor.checkedAt && asOf ? `checked ${formatAgo(monitor.checkedAt, asOf)}` : null
  return (
    <div className={`uptime-row ${bad ? 'is-attn' : ''}`} role="row">
      <span className="uptime-name" role="cell">
        <i className={`dot ${monitor.status === 'up' ? 'dot-ok' : bad ? 'dot-warn' : ''}`} aria-hidden="true" />
        <span className="uptime-text">
          <span className="uptime-title">
            {monitor.name}
            {showGroup && monitor.group && <span className="chip tag">{monitor.group}</span>}
          </span>
          <span className={`uptime-sub ${bad ? 'text-warn' : ''}`}>
            {monitorLabel(monitor)}
            {bad && monitor.message && ` · ${monitor.message}`}
            {checked && ` · ${checked}`}
          </span>
        </span>
      </span>
      <Beats beats={monitor.recent} name={monitor.name} />
      <span role="cell">
        <Sparkline beats={monitor.recent} label={`${monitor.name} response times`} />
      </span>
      <span role="cell" className="uptime-num text-faint">
        {monitor.pingMs === null ? '—' : `${monitor.pingMs} ms`}
      </span>
      <span role="cell" className={`uptime-num uptime-pct ${bad ? 'text-warn' : ''}`}>
        {uptime === null ? '—' : `${(uptime * 100).toFixed(uptime >= 0.9995 ? 0 : 1)}%`}
      </span>
    </div>
  )
}

// The last checks as thin bars, oldest first, like Kuma's own status page.
function Beats({ beats, name }: { beats: UptimeBeat[]; name: string }) {
  const down = beats.filter((b) => b.status === 'down').length
  return (
    <span
      className="uptime-beats"
      role="cell"
      aria-label={down ? `${name}: ${down} of the last ${beats.length} checks failed` : `${name}: last ${beats.length} checks up`}
    >
      {beats.map((b, i) => (
        <i key={i} className={`beat beat-${b.status}`} aria-hidden="true" />
      ))}
    </span>
  )
}

export default UptimeList
