import { useEffect, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { type HomeEntity } from '../types/Snapshot'
import IssueIcon from './IssueIcon'

// Sends a command for one entity and waits for Home Assistant to confirm it.
//
// The control always shows HA's real state, never what we hoped would happen: after
// a tap it waits (disabled) until the next snapshot shows the state moved. The API
// refreshes HA right after the command, so that's usually under a second.
function useEntityCommand(entity: HomeEntity, action: 'toggle' | 'play-pause', onSignedOut: () => void) {
  const [pendingFrom, setPendingFrom] = useState<string | null>(null) // the state we tapped away from
  const [error, setError] = useState<string | null>(null)
  // Worked out on each render, so the moment a new snapshot arrives the control is live again.
  const waiting = pendingFrom !== null && entity.state === pendingFrom

  // Don't wait forever if Home Assistant ignored us (a bulb that's offline, say).
  useEffect(() => {
    if (pendingFrom === null) return
    const timer = setTimeout(() => setPendingFrom(null), 10_000)
    return () => clearTimeout(timer)
  }, [pendingFrom])

  async function run() {
    setError(null)
    setPendingFrom(entity.state)
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(entity.entityId)}/${action}`)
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

  return { waiting, error, run }
}

type Props = { entity: HomeEntity; label: string; onSignedOut: () => void; small?: boolean }

// An on/off switch for a light, plug, fan or toggle helper.
export function EntityToggle({ entity, label, onSignedOut, small = false }: Props) {
  const { waiting, error, run } = useEntityCommand(entity, 'toggle', onSignedOut)
  return (
    <span className="toggle">
      {error && <IssueIcon label={`Why ${label} didn't change`} message={error} />}
      <input
        type="checkbox"
        role="switch"
        className={`switch ${small ? 'switch-small' : ''}`}
        aria-label={`${label}: ${entity.state === 'on' ? 'on' : 'off'}`}
        checked={entity.state === 'on'}
        disabled={waiting}
        aria-busy={waiting}
        onChange={() => void run()}
      />
    </span>
  )
}

// Play/pause for a Music Assistant player.
export function PlayPauseButton({ entity, label, onSignedOut }: Props) {
  const { waiting, error, run } = useEntityCommand(entity, 'play-pause', onSignedOut)
  const playing = entity.state === 'playing'
  return (
    <span className="toggle">
      {error && <IssueIcon label={`Why ${label} didn't change`} message={error} />}
      <button
        type="button"
        className="icon-button"
        aria-label={`${playing ? 'Pause' : 'Play'} ${label}`}
        disabled={waiting}
        aria-busy={waiting}
        onClick={() => void run()}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
    </span>
  )
}

function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3 1.5v11l9-5.5z" fill="currentColor" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="2.5" y="1.5" width="3.2" height="11" rx="0.8" fill="currentColor" />
      <rect x="8.3" y="1.5" width="3.2" height="11" rx="0.8" fill="currentColor" />
    </svg>
  )
}
