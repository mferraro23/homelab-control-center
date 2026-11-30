import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { formatAgo, formatCount } from '../format'
import { type Polled } from '../live'
import { type PiHoleSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; pihole: Polled<PiHoleSummary> }

// Pi-hole at a glance: is it blocking, and how much. The numbers are Pi-hole's own
// (its "last 24 hours" window), read through the API with the app password.
function PiHolePage({ health, pihole }: Props) {
  const data = pihole.data
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Pi-hole</h1>
          <p className="subtitle">DNS and ad blocking for the whole network</p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Pi-hole" source={pihole} />
        </div>
      </header>

      <SourceMessage name="Pi-hole" source={pihole} />

      {data && (
        <>
          <p className={`status lead ${data.blockingEnabled ? '' : 'text-warn'}`}>
            <i className={`dot ${data.blockingEnabled ? 'dot-ok' : 'dot-warn'}`} aria-hidden="true" />
            {data.blockingEnabled ? 'Blocking is on' : 'Blocking is off: ads and trackers are getting through'}
          </p>

          <dl className="stat-grid">
            <Stat label="Queries" value={formatCount(data.queriesTotal)} note="last 24 hours" />
            <Stat
              label="Blocked"
              value={formatCount(data.queriesBlocked)}
              note={`${data.percentBlocked.toFixed(1)}% of queries`}
            />
            <Stat label="Active clients" value={formatCount(data.activeClients)} note="devices asking Pi-hole" />
            <Stat
              label="Blocklist"
              value={formatCount(data.domainsOnBlocklist)}
              note={
                data.gravityUpdatedAt && pihole.updatedAt
                  ? `domains, updated ${formatAgo(data.gravityUpdatedAt, pihole.updatedAt)}`
                  : 'domains'
              }
            />
          </dl>

          <p className="hint">
            Pausing blocking from here comes later: it changes something, so it waits for dashboard login.
          </p>
        </>
      )}
    </>
  )
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd className="stat-value num">{value}</dd>
      {note && <dd className="stat-note">{note}</dd>}
    </div>
  )
}

export default PiHolePage
