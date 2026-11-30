import { formatAgo } from '../format'
import { monitorLabel, needsAttention } from '../services'
import { type UptimeMonitor } from '../types/Snapshot'
import Sparkline from './Sparkline'

// One Uptime Kuma monitor as a tile: status with a pulsing dot while it's up, the
// response-time sparkline, the 24 h uptime, and why it's down when it is. Used by the
// board's Uptime tab and the desktop Uptime page (which also shows when it was last
// checked, and the group when there's more than one).
function UptimeTile({
  monitor,
  asOf,
  detailed = false,
  showGroup = false,
}: {
  monitor: UptimeMonitor
  asOf: Date | null
  detailed?: boolean
  showGroup?: boolean // only worth showing when the monitors are in more than one group
}) {
  const bad = needsAttention(monitor)
  const uptime = monitor.uptime24h
  return (
    <div className={`board-tile uptime-tile ${bad ? 'board-tile-attn' : ''} is-${monitor.status}`}>
      <span className="uptime-tile-head">
        <span className="board-tile-label">{monitor.name}</span>
        {showGroup && monitor.group && <span className="chip tag">{monitor.group}</span>}
      </span>
      <span className={`status ${bad ? 'text-warn' : ''}`}>
        <i className={`dot ${monitor.status === 'up' ? 'dot-ok dot-pulse' : bad ? 'dot-warn' : ''}`} aria-hidden="true" />
        {monitorLabel(monitor)}
        {monitor.pingMs !== null && <span className="mono text-faint"> · {monitor.pingMs} ms</span>}
      </span>
      {bad && monitor.message && <span className="uptime-why">{monitor.message}</span>}
      <Sparkline beats={monitor.recent ?? []} label={`${monitor.name} response times`} />
      <span className="uptime-24h mono">
        {uptime !== null && `${(uptime * 100).toFixed(uptime >= 0.9995 ? 0 : 1)}% · 24 h`}
        {detailed && monitor.checkedAt && asOf && `${uptime !== null ? ' · ' : ''}checked ${formatAgo(monitor.checkedAt, asOf)}`}
      </span>
    </div>
  )
}

export default UptimeTile
