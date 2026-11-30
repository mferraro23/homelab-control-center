import { type Auth } from '../auth'
import PiHoleOverview from '../components/pihole/PiHoleOverview'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { type Polled } from '../live'
import { type PiHoleSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; pihole: Polled<PiHoleSummary>; auth: Auth }

// Pi-hole, run from here: pause or resume blocking, see what it's blocking right now
// and let a domain through, keep your own allow/deny lists, and update the blocklists.
// Viewing is open; changing anything needs the dashboard sign-in (Settings → Controls).
function PiHolePage({ health, pihole, auth }: Props) {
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

      <PiHoleOverview
        pihole={pihole}
        canControl={auth.controlsEnabled && auth.signedIn}
        controlsEnabled={auth.controlsEnabled}
        onSignedOut={auth.refresh}
        variant="page"
      />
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
