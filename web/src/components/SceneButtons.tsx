import { useEffect, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { type HomeEntity } from '../types/Snapshot'
import IssueIcon from './IssueIcon'

type Props = { scenes: HomeEntity[]; canControl: boolean; onSignedOut: () => void }

// One-tap buttons for Home Assistant scenes and scripts ("Good night", "Movie time").
// What each one does is set up in HA; the dashboard only runs it. Used by the Home
// page and the status board's Home tab. Without a sign-in they show, but disabled.
function SceneButtons({ scenes, canControl, onSignedOut }: Props) {
  if (scenes.length === 0) return null
  return (
    <section className="scenes" aria-label="Scenes">
      {scenes.map((scene) => (
        <SceneButton key={scene.entityId} scene={scene} canControl={canControl} onSignedOut={onSignedOut} />
      ))}
    </section>
  )
}

type Status = 'idle' | 'sending' | 'done'

function SceneButton({ scene, canControl, onSignedOut }: { scene: HomeEntity; canControl: boolean; onSignedOut: () => void }) {
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  // A script that's still going (a fade, a delay) reports "on" until it finishes.
  const running = scene.domain === 'script' && scene.state === 'on'

  // "Done" shows briefly, then the button goes back to normal.
  useEffect(() => {
    if (status !== 'done') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])

  async function run() {
    setError(null)
    setStatus('sending')
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(scene.entityId)}/activate`)
      setStatus('done')
    } catch (err) {
      setStatus('idle')
      if (err instanceof ApiError && err.status === 401) {
        setError('Signed out (the API may have restarted). Sign in again under Settings.')
        onSignedOut()
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
  }

  const label = status === 'done' ? 'Done' : running ? 'Running…' : null
  return (
    <span className="scene">
      <button
        type="button"
        className={`scene-button ${status === 'done' ? 'is-done' : ''} ${running ? 'is-running' : ''}`}
        disabled={!canControl || status === 'sending'}
        aria-busy={status === 'sending' || running}
        title={canControl ? undefined : 'Sign in under Settings to use scenes'}
        onClick={() => void run()}
      >
        <span className="scene-name">{scene.name}</span>
        {label && <span className="scene-status">{label}</span>}
      </button>
      {error && <IssueIcon label={`Why ${scene.name} didn't run`} message={error} />}
    </span>
  )
}

export default SceneButtons
