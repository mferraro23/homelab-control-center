import { useEffect, useRef, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { type HomeEntity } from '../types/Snapshot'
import IssueIcon from './IssueIcon'

type Props = { automations: HomeEntity[]; canControl: boolean; onSignedOut: () => void }

// One "Automations" button that opens a list of Home Assistant scenes and scripts
// ("Good night", "Movie time"). Tap one to run it. What each one does is set up in HA;
// the dashboard only runs it. Used by the Home page and the board's Home tab.
//
// A native <dialog> opened with showModal(): the browser traps focus inside it,
// closes it on Escape, and draws ::backdrop (blurred in App.css) behind it.
function Automations({ automations, canControl, onSignedOut }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)

  return (
    <>
      <button type="button" className="button-quiet automations-open" onClick={() => dialog.current?.showModal()}>
        <SparkIcon />
        Automations
        {automations.length > 0 && <span className="num text-faint">{automations.length}</span>}
      </button>

      <dialog
        ref={dialog}
        className="automations-dialog"
        aria-labelledby="automations-heading"
        // A click on the backdrop lands on the <dialog> itself; clicks inside land on its children.
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
      >
        <header className="automations-head">
          <h2 id="automations-heading">Automations</h2>
          <button
            type="button"
            className="icon-button icon-button-quiet"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <CloseIcon />
          </button>
        </header>

        {automations.length === 0 ? (
          <p className="automations-empty">
            No automations yet. Make a scene or script in Home Assistant (Settings → Automations &amp; scenes) and it
            shows up here.
          </p>
        ) : (
          <>
            {!canControl && <p className="automations-hint">Sign in under Settings to run these.</p>}
            <ul className="automations-list">
              {automations.map((automation) => (
                <AutomationRow
                  key={automation.entityId}
                  automation={automation}
                  canControl={canControl}
                  onSignedOut={onSignedOut}
                />
              ))}
            </ul>
          </>
        )}
      </dialog>
    </>
  )
}

type Status = 'idle' | 'sending' | 'done'

function AutomationRow({
  automation,
  canControl,
  onSignedOut,
}: {
  automation: HomeEntity
  canControl: boolean
  onSignedOut: () => void
}) {
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  // A script that's still going (a fade, a delay) reports "on" until it finishes.
  const running = automation.domain === 'script' && automation.state === 'on'

  // "Done" shows briefly, then the row goes back to normal.
  useEffect(() => {
    if (status !== 'done') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])

  async function run() {
    setError(null)
    setStatus('sending')
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(automation.entityId)}/activate`)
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

  const done = status === 'done'
  const state = done ? 'Done' : running ? 'Running…' : status === 'sending' ? 'Starting…' : canControl ? 'Run' : null
  return (
    <li className="automation">
      <button
        type="button"
        className={`automation-run ${done || running ? 'is-done' : ''}`}
        disabled={!canControl || status === 'sending'}
        aria-busy={status === 'sending' || running}
        onClick={() => void run()}
      >
        <span className="automation-text">
          <span className="automation-name">{automation.name}</span>
          <span className="automation-kind">{automation.domain === 'scene' ? 'Scene' : 'Script'}</span>
        </span>
        {state && <span className="automation-state">{state}</span>}
      </button>
      {error && <IssueIcon label={`Why ${automation.name} didn't run`} message={error} />}
    </li>
  )
}

function SparkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M7 1.5 8.3 5.7 12.5 7 8.3 8.3 7 12.5 5.7 8.3 1.5 7 5.7 5.7z" fill="currentColor" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="m3.5 3.5 7 7m0-7-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

export default Automations
