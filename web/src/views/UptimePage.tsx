import IssueIcon from '../components/IssueIcon'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { formatAgo } from '../format'
import { type Polled } from '../live'
import { monitorLabel, needsAttention } from '../services'
import { type UptimeMonitor, type UptimeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  uptime: Polled<UptimeSummary> // without the monitors hidden in Settings
  hiddenCount: number
}

// Uptime Kuma's monitors, read from its status page. Same idea as the node table:
// healthy rows stay quiet, a down monitor gets a tinted row and the reason.
function UptimePage({ health, uptime, hiddenCount }: Props) {
  const monitors = uptime.data?.monitors ?? []
  const up = monitors.filter((m) => m.status === 'up').length

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Uptime</h1>
          <p className="subtitle">
            Monitors on Uptime Kuma's “{uptime.data?.title ?? 'status'}” page
          </p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Uptime Kuma" source={uptime} />
        </div>
      </header>

      {monitors.length > 0 && (
        <span className="chip count num">
          {up} of {monitors.length} up
        </span>
      )}
      {hiddenCount > 0 && (
        <a className="chip count hidden-note" href="#/settings">
          {hiddenCount} hidden · change in Settings
        </a>
      )}

      <SourceMessage name="Uptime Kuma" source={uptime} />
      {uptime.data && monitors.length === 0 && (
        <p className="empty">
          {hiddenCount > 0
            ? 'Every monitor is hidden on this device. Show them again in Settings.'
            : 'This status page has no monitors. Add some to it in Uptime Kuma.'}
        </p>
      )}

      {monitors.length > 0 && uptime.updatedAt && (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Monitor</th>
              <th scope="col">Status</th>
              <th scope="col" className="col-optional">
                Response
              </th>
              <th scope="col">24 h</th>
              <th scope="col" className="col-optional">
                Checked
              </th>
            </tr>
          </thead>
          <tbody>
            {monitors.map((monitor) => (
              <MonitorRow key={monitor.id} monitor={monitor} asOf={uptime.updatedAt!} />
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

function MonitorRow({ monitor, asOf }: { monitor: UptimeMonitor; asOf: Date }) {
  const attention = needsAttention(monitor)
  return (
    <tr className={attention ? 'row-attn' : undefined}>
      <td>
        <div className="cell-node">
          <span className="node-name">{monitor.name}</span>
          {monitor.group && <span className="chip tag">{monitor.group}</span>}
        </div>
      </td>
      <td>
        <span className={`status ${attention ? 'text-warn' : ''}`}>
          <i className={`dot ${monitor.status === 'up' ? 'dot-ok' : attention ? 'dot-warn' : ''}`} aria-hidden="true" />
          {monitorLabel(monitor)}
          {attention && monitor.message && (
            <IssueIcon label={`Why ${monitor.name} is down`} message={monitor.message} align="start" />
          )}
        </span>
      </td>
      <td className="col-optional num">{monitor.pingMs === null ? '–' : `${monitor.pingMs} ms`}</td>
      <td className="num">{monitor.uptime24h === null ? '–' : `${(monitor.uptime24h * 100).toFixed(1)}%`}</td>
      <td className="col-optional col-seen num">{monitor.checkedAt ? formatAgo(monitor.checkedAt, asOf) : '–'}</td>
    </tr>
  )
}

export default UptimePage
