import { useEffect, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { type Auth } from '../auth'
import IssueIcon from '../components/IssueIcon'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { formatAgo } from '../format'
import { type Polled } from '../live'
import { type HomeEntity, type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; home: Polled<HomeSummary>; auth: Auth }

const DOMAIN_LABELS: Record<string, string> = {
  light: 'Lights',
  switch: 'Switches',
  fan: 'Fans',
  input_boolean: 'Toggles',
  media_player: 'Media players',
}

// Mirrors HomeAssistantConnector.ToggleDomains in the API, which has the final say.
const TOGGLE_DOMAINS = ['light', 'switch', 'fan', 'input_boolean']

// Home Assistant's lights, switches, fans and players, live. Lights, switches and
// fans get a switch once this browser is signed in (Settings → Controls).
function HomePage({ health, home, auth }: Props) {
  const entities = home.data?.entities ?? []
  // The API sends them sorted by domain, then name; split them into one table per domain.
  const groups = new Map<string, HomeEntity[]>()
  for (const entity of entities) {
    groups.set(entity.domain, [...(groups.get(entity.domain) ?? []), entity])
  }
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Home</h1>
          <p className="subtitle">
            Home Assistant, live.{' '}
            {!auth.checked
              ? ''
              : !auth.controlsEnabled
                ? 'Controls are turned off on the API.'
                : canControl
                  ? 'Tap a switch to turn it on or off.'
                  : (
                      <>
                        <a href="#/settings">Sign in under Settings</a> to use the switches.
                      </>
                    )}
          </p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Home Assistant" source={home} />
        </div>
      </header>

      <SourceMessage name="Home Assistant" source={home} />
      {home.data && entities.length === 0 && (
        <p className="empty">Home Assistant has no lights, switches, fans, toggle helpers or media players.</p>
      )}

      {home.updatedAt &&
        [...groups].map(([domain, list]) => (
          <section key={domain} className="entity-group">
            <h2 className="eyebrow">{DOMAIN_LABELS[domain] ?? domain}</h2>
            <table className="data-table">
              <tbody>
                {list.map((entity) => (
                  <EntityRow
                    key={entity.entityId}
                    entity={entity}
                    asOf={home.updatedAt!}
                    canControl={canControl}
                    onSignedOut={auth.refresh}
                  />
                ))}
              </tbody>
            </table>
          </section>
        ))}
    </>
  )
}

function EntityRow({
  entity,
  asOf,
  canControl,
  onSignedOut,
}: {
  entity: HomeEntity
  asOf: Date
  canControl: boolean
  onSignedOut: () => void
}) {
  const unavailable = entity.state === 'unavailable'
  const active = ['on', 'playing'].includes(entity.state)
  const toggleable = TOGGLE_DOMAINS.includes(entity.domain)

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
      <td className="cell-control">
        {toggleable && canControl && !unavailable && <Toggle entity={entity} onSignedOut={onSignedOut} />}
      </td>
    </tr>
  )
}

// The switch shows Home Assistant's real state, not what we asked for: after a tap it
// waits (disabled) until the next snapshot from the API shows the change. The API
// refreshes Home Assistant right after the command, so that's usually under a second.
function Toggle({ entity, onSignedOut }: { entity: HomeEntity; onSignedOut: () => void }) {
  const [pendingFrom, setPendingFrom] = useState<string | null>(null) // the state we tapped away from
  const [error, setError] = useState<string | null>(null)
  // Waiting until the state moves away from where it was when we tapped. Worked out
  // on each render, so the moment a new snapshot arrives the switch is live again.
  const waiting = pendingFrom !== null && entity.state === pendingFrom

  // Don't wait forever if Home Assistant ignored us (a bulb that's offline, say).
  useEffect(() => {
    if (pendingFrom === null) return
    const timer = setTimeout(() => setPendingFrom(null), 10_000)
    return () => clearTimeout(timer)
  }, [pendingFrom])

  async function toggle() {
    setError(null)
    setPendingFrom(entity.state)
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(entity.entityId)}/toggle`)
    } catch (err) {
      setPendingFrom(null)
      if (err instanceof ApiError && err.status === 401) {
        setError('Signed out (the API may have restarted). Sign in again under Settings.')
        onSignedOut()
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
  }

  return (
    <span className="toggle">
      {error && <IssueIcon label={`Why ${entity.name} didn't change`} message={error} />}
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-label={`${entity.name}: ${entity.state === 'on' ? 'on' : 'off'}`}
        checked={entity.state === 'on'}
        disabled={waiting}
        aria-busy={waiting}
        onChange={() => void toggle()}
      />
    </span>
  )
}

export default HomePage
