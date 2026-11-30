import { type Polled } from '../live'
import IssueIcon from './IssueIcon'

// Shared by the Pi-hole, Uptime and Home pages (and the same idea as NodesState on
// the Cluster page): one line of text for "not set up", "loading" and "failed",
// and nothing at all once there's data to show.

// Where each source's settings live, for the "not set up" message.
const SETUP_HINT: Record<string, string> = {
  'Pi-hole': 'PiHole__BaseUrl (and PiHole__Password)',
  'Uptime Kuma': 'UptimeKuma__BaseUrl (and UptimeKuma__StatusPageSlug)',
  'Home Assistant': 'HomeAssistant__BaseUrl and HomeAssistant__Token',
}

export function SourceMessage<T>({ name, source }: { name: string; source: Polled<T> }) {
  if (!source.configured) {
    return (
      <p className="empty">
        {name} isn't set up yet. The API needs {SETUP_HINT[name] ?? 'its address'}: see docs/phase-4-guide.md.
      </p>
    )
  }
  if (!source.data && source.error) {
    return (
      <p className="empty">
        {name} unavailable
        <IssueIcon label={`Why ${name} is unavailable`} message={source.error} align="start" />
      </p>
    )
  }
  if (!source.data) return <p className="empty">Loading {name}…</p>
  return null
}

// "Updated 2:14:05 PM", or "Stale since ..." with a "!" when the latest update failed.
export function UpdatedAt<T>({ name, source }: { name: string; source: Polled<T> }) {
  if (!source.updatedAt) return null
  return (
    <span className={`num ${source.error ? 'text-warn' : ''}`}>
      {source.error ? 'Stale since ' : 'Updated '}
      {source.updatedAt.toLocaleTimeString()}
      {source.error && (
        <IssueIcon label={`Why the ${name} data is stale`} message={`Couldn't refresh: ${source.error}`} />
      )}
    </span>
  )
}
