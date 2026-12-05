import { useMemo } from 'react'
import { formatCount } from '../../format'
import { type Polled } from '../../live'
import { type PiHoleSummary } from '../../types/Snapshot'
import AnimatedNumber from '../AnimatedNumber'
import ActivityChart from './ActivityChart'
import BlockedFeed from './BlockedFeed'
import BlockingControl from './BlockingControl'
import DomainLists from './DomainLists'
import GravityUpdate from './GravityUpdate'
import TopList from './TopList'

type Props = {
  pihole: Polled<PiHoleSummary>
  canControl: boolean
  controlsEnabled: boolean
  onSignedOut: () => void
  variant: 'page' | 'board'
}

// Everything Pi-hole: one card with the pause/resume control and the numbers
// (including the blocklist and its update button), 24 hours of activity, what it's blocking right
// now (with "Allow"), the top lists, and your own allow/deny lists. The desktop page
// and the board's Pi-hole tab both use this; the board is a bit more compact.
function PiHoleOverview({ pihole, canControl, controlsEnabled, onSignedOut, variant }: Props) {
  const data = pihole.data
  const allowed = useMemo(() => new Set(data?.allowed.map((d) => d.domain)), [data?.allowed])
  if (!data) return null
  const board = variant === 'board'

  return (
    <div className={`pihole pihole-${variant}`}>
      <section className="pihole-summary" aria-label="Blocking and today's numbers">
        <BlockingControl
          data={data}
          updatedAt={pihole.updatedAt}
          canControl={canControl}
          controlsEnabled={controlsEnabled}
          onSignedOut={onSignedOut}
        />
        <dl className="pihole-numbers">
          <Number label="Queries" value={data.queriesTotal} note="last 24 hours" accent />
          <Number
            label="Blocked"
            value={data.queriesBlocked}
            note={`${data.percentBlocked.toFixed(1)}% · ads and trackers`}
          />
          <Number label="Clients" value={data.activeClients} note="devices using it" />
          <GravityUpdate data={data} canControl={canControl} onSignedOut={onSignedOut} />
        </dl>
      </section>

      <ActivityChart history={data.history} compact={board} />

      <div className="pihole-columns">
        <BlockedFeed
          recent={data.recentBlocked}
          allowed={allowed}
          asOf={pihole.updatedAt}
          canControl={canControl}
          onSignedOut={onSignedOut}
          limit={board ? 7 : 10}
        />
        <div className="pihole-tops">
          <TopList title="Most blocked" items={data.topBlocked} tone="blocked" limit={board ? 5 : 8} />
          {!board && <TopList title="Busiest devices" items={data.topClients} tone="clients" limit={8} />}
        </div>
      </div>

      <DomainLists allowed={data.allowed} denied={data.denied} canControl={canControl} onSignedOut={onSignedOut} />
    </div>
  )
}

function Number({ label, value, note, accent = false }: { label: string; value: number; note: string; accent?: boolean }) {
  return (
    <div className={`pihole-number ${accent ? 'is-accent' : ''}`}>
      <dt>{label}</dt>
      <dd className="pihole-number-value num">
        <AnimatedNumber value={value} format={(n) => formatCount(Math.round(n))} />
      </dd>
      <dd className="pihole-number-note">{note}</dd>
    </div>
  )
}

export default PiHoleOverview
