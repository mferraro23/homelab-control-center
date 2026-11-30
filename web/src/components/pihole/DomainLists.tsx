import { useState } from 'react'
import { type PiHoleListedDomain } from '../../types/Snapshot'
import IssueIcon from '../IssueIcon'
import { usePiHoleCommand } from './usePiHoleCommand'

type Props = {
  allowed: PiHoleListedDomain[]
  denied: PiHoleListedDomain[]
  canControl: boolean
  onSignedOut: () => void
}

type List = 'allow' | 'deny'

// Pi-hole's own exceptions, on top of the downloaded blocklists: domains always let
// through (allow) or always blocked (deny). Add one by name, remove with ×. Typing
// in the box also filters both lists, so it doubles as "is this already listed?".
function DomainLists({ allowed, denied, canControl, onSignedOut }: Props) {
  const { busy, error, run } = usePiHoleCommand(onSignedOut)
  const [domain, setDomain] = useState('')
  const [list, setList] = useState<List>('deny')
  const filter = domain.trim().toLowerCase()
  const matches = (items: PiHoleListedDomain[]) => (filter ? items.filter((d) => d.domain.includes(filter)) : items)

  async function add(event: React.FormEvent) {
    event.preventDefault()
    if (!domain.trim()) return
    if (await run('add', `/api/pihole/domains/${list}/add`, { domain })) setDomain('')
  }

  return (
    <section className="lists">
      <div className="panel-head">
        <h2 className="eyebrow">Your lists</h2>
        {error && <IssueIcon label="Why Pi-hole didn't change" message={error} />}
      </div>

      {canControl && (
        <form className="list-add" onSubmit={(e) => void add(e)}>
          <input
            className="text-input mono"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Find or add a domain"
            aria-label="Domain to find or add"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          />
          <div className="segmented" role="radiogroup" aria-label="Which list">
            {(['deny', 'allow'] as const).map((value) => (
              <label key={value} className={list === value ? 'selected' : undefined}>
                <input type="radio" name="list" value={value} checked={list === value} onChange={() => setList(value)} />
                {value === 'deny' ? 'Block' : 'Allow'}
              </label>
            ))}
          </div>
          <button type="submit" className="button" disabled={busy !== null || !domain.trim()} aria-busy={busy === 'add'}>
            Add
          </button>
        </form>
      )}

      <div className="list-columns">
        <DomainColumn title="Always allowed" list="allow" items={matches(allowed)} total={allowed.length} canControl={canControl} busy={busy} run={run} />
        <DomainColumn title="Always blocked" list="deny" items={matches(denied)} total={denied.length} canControl={canControl} busy={busy} run={run} />
      </div>
    </section>
  )
}

function DomainColumn({
  title,
  list,
  items,
  total,
  canControl,
  busy,
  run,
}: {
  title: string
  list: List
  items: PiHoleListedDomain[]
  total: number
  canControl: boolean
  busy: string | null
  run: (key: string, url: string, body?: unknown) => Promise<boolean>
}) {
  return (
    <div className={`list-column list-${list}`}>
      <h3 className="list-title">
        {title}{' '}
        <span className="text-faint num">{items.length === total ? total : `${items.length} of ${total}`}</span>
      </h3>
      {items.length === 0 ? (
        <p className="list-empty">{total === 0 ? 'None' : 'No match'}</p>
      ) : (
        <ul className="list-items">
          {items.map((item) => (
            <li key={item.domain} className="list-item">
              <span className="mono list-domain" title={item.comment ?? undefined}>
                {item.domain}
              </span>
              {canControl && (
                <button
                  type="button"
                  className="icon-button icon-button-quiet"
                  aria-label={`Remove ${item.domain} from ${title.toLowerCase()}`}
                  disabled={busy !== null}
                  aria-busy={busy === `remove-${item.domain}`}
                  onClick={() => void run(`remove-${item.domain}`, `/api/pihole/domains/${list}/remove`, { domain: item.domain })}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default DomainLists
