import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import UptimeTile from '../components/UptimeTile'
import { type Polled } from '../live'
import { type UptimeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  uptime: Polled<UptimeSummary> // without the monitors hidden in Settings
  hiddenCount: number
}

// Uptime Kuma's monitors, read from its status page, as tiles (the same ones as the
// board): healthy ones stay quiet, a down monitor turns orange and says why.
function UptimePage({ health, uptime, hiddenCount }: Props) {
  const monitors = uptime.data?.monitors ?? []
  const up = monitors.filter((m) => m.status === 'up').length
  const severalGroups = new Set(monitors.map((m) => m.group)).size > 1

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

      {monitors.length > 0 && (
        <div className="board-tiles uptime-tiles uptime-page-tiles">
          {monitors.map((monitor) => (
            <UptimeTile key={monitor.id} monitor={monitor} asOf={uptime.updatedAt} detailed showGroup={severalGroups} />
          ))}
        </div>
      )}
    </>
  )
}

export default UptimePage
