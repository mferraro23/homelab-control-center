import { useEffect, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { formatTime, sunLightsOn } from '../sun'
import { type SunInfo } from '../types/Snapshot'
import IssueIcon from './IssueIcon'

// "Lights follow the sun": Home Assistant automations (automation.sun_*) turn the
// living room on at sunset and warm the Tri-Lamps later. HA runs them; the dashboard
// shows when the next one is and turns them all on or off. docs/sun-lights-guide.md.

// The switch in Home settings (bottom of the Home page). Like the light switches, it shows what HA reports, and
// waits (disabled) after a tap until the next snapshot shows the change.
export function SunLightsSwitch({ sun, labelId, onSignedOut }: { sun: SunInfo; labelId: string; onSignedOut: () => void }) {
  const on = sunLightsOn(sun)
  const [pendingFrom, setPendingFrom] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const waiting = pendingFrom !== null && on === pendingFrom

  useEffect(() => {
    if (pendingFrom === null) return
    const timer = setTimeout(() => setPendingFrom(null), 10_000)
    return () => clearTimeout(timer)
  }, [pendingFrom])

  async function set(enabled: boolean) {
    setError(null)
    setPendingFrom(on)
    try {
      await postCommand('/api/home/sun-lights', { enabled })
    } catch (err) {
      setPendingFrom(null)
      if (err instanceof ApiError && err.status === 401) {
        setError('Signed out (the API may have restarted). Sign in again above.')
        onSignedOut()
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
  }

  return (
    <span className="toggle">
      {error && <IssueIcon label="Why it didn't change" message={error} />}
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-labelledby={labelId}
        checked={on}
        disabled={waiting}
        onChange={(event) => void set(event.target.checked)}
      />
    </span>
  )
}

// One line for the board's Home tab: what the lights will do next, or that it's off.
export function SunSchedule({ sun, clock }: { sun: SunInfo; clock: '12h' | '24h' }) {
  if (sun.automations.length === 0) return null
  const on = sunLightsOn(sun)
  return (
    <p className={`sun-schedule ${on ? '' : 'is-off'}`}>
      <SunIcon />
      {on ? (
        <>
          Lights follow the sun
          {sun.nextSetting && (
            <span className="sun-schedule-next">· next: sunset at {formatTime(sun.nextSetting, clock)}</span>
          )}
        </>
      ) : (
        <>Lights follow the sun: off</>
      )}
    </p>
  )
}

function SunIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M17 18a5 5 0 0 0-10 0" />
      <path d="M12 9V2M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1M16 5l-4 4-4-4" />
    </svg>
  )
}
