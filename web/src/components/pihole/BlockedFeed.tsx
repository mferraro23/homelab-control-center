import { useState } from 'react'
import { formatAgo } from '../../format'
import { type PiHoleBlockedQuery } from '../../types/Snapshot'
import IssueIcon from '../IssueIcon'
import { usePiHoleCommand } from './usePiHoleCommand'

type Props = {
  recent: PiHoleBlockedQuery[]
  allowed: Set<string>
  asOf: Date | null
  canControl: boolean
  onSignedOut: () => void
  limit?: number
}

// What Pi-hole just blocked, newest at the top. Domains that weren't there on the
// last update slide in. If a site is broken because something it needs is blocked,
// it's usually right here: "Allow" lets it through for every device.
function BlockedFeed({ recent, allowed, asOf, canControl, onSignedOut, limit = 10 }: Props) {
  const { busy, error, run } = usePiHoleCommand(onSignedOut)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null) // just allowed, offer Undo

  // Only new arrivals animate, not the whole list on every load. When a new list
  // comes in, compare it with the previous one (React's "adjust state when a prop
  // changes" pattern: set state during render, no effect needed).
  const [previous, setPrevious] = useState(recent)
  const [fresh, setFresh] = useState<Set<string>>(() => new Set())
  if (recent !== previous) {
    const before = new Set(previous.map(key))
    setFresh(new Set(recent.map(key).filter((k) => !before.has(k))))
    setPrevious(recent)
  }
  const items = recent.slice(0, limit)

  async function allow(domain: string) {
    if (await run(`allow-${domain}`, '/api/pihole/domains/allow/add', { domain })) setDone(domain)
    setConfirming(null)
  }

  async function undo(domain: string) {
    if (await run(`undo-${domain}`, '/api/pihole/domains/allow/remove', { domain })) setDone(null)
  }

  return (
    <section className="feed" aria-labelledby="feed-heading">
      <div className="panel-head">
        <h2 id="feed-heading" className="eyebrow">
          <span className="live-dot" aria-hidden="true" /> Just blocked
        </h2>
        {done && (
          <span className="feed-done" role="status">
            Allowed <b className="mono">{done}</b>
            <button type="button" className="link-button" disabled={busy !== null} onClick={() => void undo(done)}>
              Undo
            </button>
          </span>
        )}
        {error && <IssueIcon label="Why Pi-hole didn't change" message={error} />}
      </div>

      {items.length === 0 ? (
        <p className="empty">Nothing blocked in the last few minutes.</p>
      ) : (
        <ul className="feed-list">
          {items.map((q) => {
            const isAllowed = allowed.has(q.domain)
            return (
              <li key={key(q)} className={`feed-item ${fresh.has(key(q)) ? 'is-new' : ''}`}>
                {confirming === q.domain ? (
                  <div className="feed-confirm">
                    <span>
                      Let <b className="mono">{q.domain}</b> through on every device?
                    </span>
                    <span className="feed-actions">
                      <button
                        type="button"
                        className="pill pill-primary"
                        disabled={busy !== null}
                        aria-busy={busy === `allow-${q.domain}`}
                        onClick={() => void allow(q.domain)}
                      >
                        Allow
                      </button>
                      <button type="button" className="pill" onClick={() => setConfirming(null)}>
                        Cancel
                      </button>
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="feed-main">
                      <span className="feed-domain mono">{q.domain}</span>
                      <span className="feed-meta">
                        {q.client}
                        {asOf && ` · ${formatAgo(q.time, asOf)}`}
                      </span>
                    </div>
                    {isAllowed ? (
                      <span className="chip">allowed</span>
                    ) : (
                      canControl && (
                        <button
                          type="button"
                          className="pill pill-quiet"
                          aria-label={`Allow ${q.domain}`}
                          onClick={() => setConfirming(q.domain)}
                        >
                          Allow
                        </button>
                      )
                    )}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const key = (q: PiHoleBlockedQuery) => `${q.domain}@${q.time}`

export default BlockedFeed
