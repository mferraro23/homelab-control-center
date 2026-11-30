import { useMemo } from 'react'
import { formatCount } from '../../format'
import { type Polled } from '../../live'
import { type PiHoleSummary } from '../../types/Snapshot'
import AnimatedNumber from '../AnimatedNumber'
import ActivityChart from './ActivityChart'
import BlockedFeed from './BlockedFeed'
import BlockedRing from './BlockedRing'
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

// Everything Pi-hole: the pause/resume control on top, the numbers, 24 hours of
// activity, what it's blocking right now (with "Allow"), the top lists, your own
// allow/deny lists and the blocklist update. The desktop page and the board's
// Services tab both use this; the board is a bit more compact.
function PiHoleOverview({ pihole, canControl, controlsEnabled, onSignedOut, variant }: Props) {
  const data = pihole.data
  const allowed = useMemo(() => new Set((data?.allowed ?? []).map((d) => d.domain)), [data?.allowed])
  if (!data) return null
  const board = variant === 'board'

  return (
    <div className={`pihole pihole-${variant}`}>
      <BlockingControl
        data={data}
        updatedAt={pihole.updatedAt}
        canControl={canControl}
        controlsEnabled={controlsEnabled}
        onSignedOut={onSignedOut}
      />

      <div className="pihole-hero">
        <BlockedRing percent={data.percentBlocked} active={data.blockingEnabled} size={board ? 120 : 112} />
        <dl className="pihole-numbers">
          <Number label="Queries" value={data.queriesTotal} note="last 24 hours" />
          <Number label="Blocked" value={data.queriesBlocked} note="ads and trackers" accent />
          <Number label="Clients" value={data.activeClients} note="devices using it" />
          {!board && <Number label="Blocklist" value={data.domainsOnBlocklist} note="domains" />}
        </dl>
      </div>

      <ActivityChart history={data.history ?? []} compact={board} />

      <div className="pihole-columns">
        <BlockedFeed
          recent={data.recentBlocked ?? []}
          allowed={allowed}
          asOf={pihole.updatedAt}
          canControl={canControl}
          onSignedOut={onSignedOut}
          limit={board ? 7 : 10}
        />
        <div className="pihole-tops">
          <TopList title="Most blocked" items={data.topBlocked ?? []} tone="blocked" limit={board ? 5 : 8} />
          {!board && <TopList title="Busiest devices" items={data.topClients ?? []} tone="clients" limit={8} />}
        </div>
      </div>

      <div className="pihole-manage">
        <DomainLists allowed={data.allowed ?? []} denied={data.denied ?? []} canControl={canControl} onSignedOut={onSignedOut} />
        <GravityUpdate data={data} canControl={canControl} onSignedOut={onSignedOut} />
      </div>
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
