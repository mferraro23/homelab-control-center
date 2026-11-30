import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { formatAgo } from '../format'
import { type Polled } from '../live'
import { type HomeEntity, type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; home: Polled<HomeSummary> }

const DOMAIN_LABELS: Record<string, string> = {
  light: 'Lights',
  switch: 'Switches',
  fan: 'Fans',
  media_player: 'Media players',
}

// Home Assistant's lights, switches and players, read-only for now. Toggles come
// once the dashboard requires a login (docs/PLAN.md, "Commands need authentication first").
function HomePage({ health, home }: Props) {
  const entities = home.data?.entities ?? []
  // The API sends them sorted by domain, then name; split them into one table per domain.
  const groups = new Map<string, HomeEntity[]>()
  for (const entity of entities) {
    groups.set(entity.domain, [...(groups.get(entity.domain) ?? []), entity])
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Home</h1>
          <p className="subtitle">Home Assistant, live. Controls come with dashboard login.</p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Home Assistant" source={home} />
        </div>
      </header>

      <SourceMessage name="Home Assistant" source={home} />
      {home.data && entities.length === 0 && (
        <p className="empty">Home Assistant has no lights, switches, fans or media players.</p>
      )}

      {home.updatedAt &&
        [...groups].map(([domain, list]) => (
          <section key={domain} className="entity-group">
            <h2 className="eyebrow">{DOMAIN_LABELS[domain] ?? domain}</h2>
            <table className="data-table">
              <tbody>
                {list.map((entity) => (
                  <EntityRow key={entity.entityId} entity={entity} asOf={home.updatedAt!} />
                ))}
              </tbody>
            </table>
          </section>
        ))}
    </>
  )
}

function EntityRow({ entity, asOf }: { entity: HomeEntity; asOf: Date }) {
  const unavailable = entity.state === 'unavailable'
  const active = ['on', 'playing'].includes(entity.state)
  return (
    <tr className={unavailable ? 'row-attn' : undefined}>
      <td className="node-name">{entity.name}</td>
      <td>
        <span className={`status ${unavailable ? 'text-warn' : ''}`}>
          <i className={`dot ${active ? 'dot-ok' : unavailable ? 'dot-warn' : ''}`} aria-hidden="true" />
          {entity.state.charAt(0).toUpperCase() + entity.state.slice(1)}
        </span>
      </td>
      <td className="text-faint">{entity.detail ?? ''}</td>
      <td className="col-optional col-seen num">{entity.lastChanged ? formatAgo(entity.lastChanged, asOf) : ''}</td>
    </tr>
  )
}

export default HomePage
