import { type PiHoleSummary } from '../../types/Snapshot'
import IssueIcon from '../IssueIcon'
import { useNow, usePiHoleCommand } from './usePiHoleCommand'

type Props = {
  data: PiHoleSummary
  updatedAt: Date | null
  canControl: boolean
  controlsEnabled: boolean
  onSignedOut: () => void
}

const PAUSES: { minutes: number | null; label: string }[] = [
  { minutes: 5, label: '5 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: null, label: 'Until resumed' },
]

// Is Pi-hole blocking, and the buttons to pause it (a site broke) or resume it.
// A pause shows a live countdown worked out from Pi-hole's own timer, so every
// screen agrees on when blocking comes back.
function BlockingControl({ data, updatedAt, canControl, controlsEnabled, onSignedOut }: Props) {
  const { busy, error, run } = usePiHoleCommand(onSignedOut)
  const paused = !data.blockingEnabled
  const timed = paused && data.blockingTimerSeconds !== null && updatedAt !== null
  const now = useNow(timed)
  const endsAt = timed ? updatedAt!.getTime() + data.blockingTimerSeconds! * 1000 : null
  const left = endsAt === null ? null : Math.max(0, Math.round((endsAt - now.getTime()) / 1000))

  const setBlocking = (enabled: boolean, minutes: number | null) =>
    run(enabled ? 'resume' : `pause-${minutes}`, '/api/pihole/blocking', enabled ? { enabled } : { enabled, minutes })

  return (
    <div className={`blocking ${paused ? 'is-paused' : 'is-on'}`}>
      <div className="blocking-state">
        <span className="blocking-orb" aria-hidden="true" />
        <div>
          <div className="blocking-title">{paused ? 'Blocking paused' : 'Blocking ads'}</div>
          <div className="blocking-sub" aria-live="polite">
            {paused
              ? left !== null
                ? `Back on in ${formatCountdown(left)}`
                : 'Ads and trackers are getting through until you resume'
              : 'Ads and trackers are blocked for every device'}
          </div>
        </div>
      </div>

      {canControl ? (
        <div className="blocking-actions">
          {paused ? (
            <button
              type="button"
              className="pill pill-primary"
              disabled={busy !== null}
              aria-busy={busy === 'resume'}
              onClick={() => void setBlocking(true, null)}
            >
              Resume blocking
            </button>
          ) : (
            <>
              <span className="blocking-label">Pause</span>
              {PAUSES.map(({ minutes, label }) => (
                <button
                  key={label}
                  type="button"
                  className="pill"
                  disabled={busy !== null}
                  aria-busy={busy === `pause-${minutes}`}
                  aria-label={minutes === null ? 'Pause blocking until resumed' : `Pause blocking for ${label}`}
                  onClick={() => void setBlocking(false, minutes)}
                >
                  {label}
                </button>
              ))}
            </>
          )}
          {error && <IssueIcon label="Why Pi-hole didn't change" message={error} />}
        </div>
      ) : (
        controlsEnabled && (
          <a className="blocking-hint" href="#/settings">
            Sign in to pause or resume
          </a>
        )
      )}
    </div>
  )
}

// 272 -> "4:32"; 3700 -> "1:01:40"
function formatCountdown(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

export default BlockingControl
