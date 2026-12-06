import { type Polled } from '../live'
import { monitorLabel } from '../services'
import { type Settings } from '../settings'
import { type UptimeSummary } from '../types/Snapshot'
import Row from './SettingRow'

// Which Uptime Kuma monitors this device shows. Hiding one here only affects the
// dashboard on this device: it disappears from the Uptime page, the "Services up"
// count and "Needs attention". Kuma keeps monitoring it and alerting as before.
export default function MonitorSettings({
  uptime,
  hidden,
  update,
}: {
  uptime: Polled<UptimeSummary>
  hidden: number[]
  update: (changes: Partial<Settings>) => void
}) {
  const monitors = uptime.data?.monitors ?? []
  const setShown = (id: number, shown: boolean) =>
    update({ hiddenMonitors: shown ? hidden.filter((h) => h !== id) : [...hidden, id] })

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Uptime monitors</h2>
      {!uptime.configured && <p className="hint">Uptime Kuma isn't set up on the API yet.</p>}
      {uptime.configured && !uptime.data && <p className="hint">Loading monitors…</p>}
      {uptime.data && monitors.length === 0 && (
        <p className="hint">The status page has no monitors. Add some to it in Uptime Kuma.</p>
      )}
      {monitors.length > 0 && (
        <>
          <p className="hint">
            Hidden monitors only disappear from this device&apos;s dashboard. Uptime Kuma still checks them and still
            sends its alerts. Only monitors on Kuma&apos;s “{uptime.data?.title}” status page are listed: add others to
            that page in Kuma to see them here.
          </p>
          {monitors.map((monitor) => (
            <Row
              key={monitor.id}
              title={monitor.name}
              description={`${monitor.group ? `${monitor.group} · ` : ''}${monitorLabel(monitor)}`}
              control={(labelId) => (
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  aria-labelledby={labelId}
                  checked={!hidden.includes(monitor.id)}
                  onChange={(event) => setShown(monitor.id, event.target.checked)}
                />
              )}
            />
          ))}
          {hidden.length > 0 && (
            <button type="button" className="button-quiet" onClick={() => update({ hiddenMonitors: [] })}>
              Show all monitors
            </button>
          )}
        </>
      )}
    </section>
  )
}
