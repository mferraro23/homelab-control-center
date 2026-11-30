import { formatAgo, formatCount } from '../../format'
import { type PiHoleSummary } from '../../types/Snapshot'
import IssueIcon from '../IssueIcon'
import { useNow, usePiHoleCommand } from './usePiHoleCommand'

type Props = { data: PiHoleSummary; canControl: boolean; onSignedOut: () => void }

// How big the blocklist is and how fresh, and a button to re-download it now (Pi-hole
// does it weekly by itself). The update runs in the background on the API, so it keeps
// going if you leave the page, and every screen shows the spinner.
function GravityUpdate({ data, canControl, onSignedOut }: Props) {
  const { busy, error, run } = usePiHoleCommand(onSignedOut)
  const runState = data.gravityRun
  const running = runState?.running === true
  const now = useNow(true, running ? 1000 : 30_000)

  return (
    <section className="gravity">
      <div>
        <div className="gravity-count">
          <span className="num">{formatCount(data.domainsOnBlocklist)}</span> domains on the blocklist
        </div>
        <div className="gravity-sub">
          {running
            ? `Updating… started ${formatAgo(runState!.startedAt, now)}`
            : runState?.succeeded === false
              ? `Last update failed: ${runState.message ?? 'no reason given'}`
              : data.gravityUpdatedAt
                ? `Updated ${formatAgo(data.gravityUpdatedAt, now)}`
                : 'Never updated'}
        </div>
      </div>
      {canControl && (
        <span className="gravity-actions">
          {error && <IssueIcon label="Why the update didn't start" message={error} />}
          <button
            type="button"
            className={`pill ${running ? 'is-spinning' : ''}`}
            disabled={running || busy !== null}
            aria-busy={running}
            onClick={() => void run('gravity', '/api/pihole/gravity')}
          >
            <svg className="pill-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {running ? 'Updating' : 'Update blocklists'}
          </button>
        </span>
      )}
    </section>
  )
}

export default GravityUpdate
