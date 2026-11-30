import { formatAgo, formatCount } from '../../format'
import { type PiHoleSummary } from '../../types/Snapshot'
import AnimatedNumber from '../AnimatedNumber'
import IssueIcon from '../IssueIcon'
import { useNow, usePiHoleCommand } from './usePiHoleCommand'

type Props = { data: PiHoleSummary; canControl: boolean; onSignedOut: () => void }

// The blocklist's size and age, as one of the numbers next to the ring, with a button
// to re-download it now (Pi-hole also does it weekly by itself). The update runs in the
// background on the API, so it keeps going if you leave, and every screen shows it.
// Rendered inside the numbers' <dl>, so it's a <div> of <dt>/<dd> like its neighbours.
function GravityUpdate({ data, canControl, onSignedOut }: Props) {
  const { busy, error, run } = usePiHoleCommand(onSignedOut)
  const runState = data.gravityRun
  const running = runState?.running === true
  const now = useNow(true, running ? 1000 : 30_000)

  return (
    <div className="pihole-number pihole-blocklist">
      <dt>Blocklist domains</dt>
      <dd className="pihole-number-value num">
        <AnimatedNumber value={data.domainsOnBlocklist} format={(n) => formatCount(Math.round(n))} />
      </dd>
      <dd className={`pihole-number-note ${runState?.succeeded === false && !running ? 'text-warn' : ''}`}>
        {running
          ? `updating… started ${formatAgo(runState!.startedAt, now)}`
          : runState?.succeeded === false
            ? `last update failed: ${runState.message ?? 'no reason given'}`
            : data.gravityUpdatedAt
              ? `updated ${formatAgo(data.gravityUpdatedAt, now)}`
              : 'never updated'}
      </dd>
      {canControl && (
        <dd className="pihole-blocklist-action">
          <button
            type="button"
            className={`pill pill-quiet ${running ? 'is-spinning' : ''}`}
            disabled={running || busy !== null}
            aria-busy={running}
            aria-label={running ? 'Updating blocklists' : 'Update blocklists now'}
            title="Re-download every blocklist (Pi-hole also does this weekly)"
            onClick={() => void run('gravity', '/api/pihole/gravity')}
          >
            <svg className="pill-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {running ? 'Updating' : 'Update'}
          </button>
          {error && <IssueIcon label="Why the update didn't start" message={error} />}
        </dd>
      )}
    </div>
  )
}

export default GravityUpdate
