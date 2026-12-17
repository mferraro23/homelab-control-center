import { useEffect, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { type Auth } from '../auth'
import { type Polled } from '../live'
import { type HomeSummary, type MusicAssistantInfo } from '../types/Snapshot'
import IssueIcon from './IssueIcon'
import Row from './SettingRow'

// The Music Assistant add-on on Home Assistant: is it up, is it updating, restart it,
// and whether HA may update it by itself. The API reads all of it from HA's update
// entity for the add-on (api/Connectors/HomeAssistantConnector.cs, MusicAssistantInfo).

type Health = { tone: 'ok' | 'warn' | 'down' | 'busy'; text: string }

function maHealth(ma: MusicAssistantInfo): Health {
  if (ma.updating) return { tone: 'busy', text: `Updating to ${ma.latestVersion ?? 'a new version'}…` }
  if (ma.players > 0 && ma.playersAvailable === 0) {
    return { tone: 'down', text: 'Down: Home Assistant can’t reach it or any of its speakers' }
  }
  const version = ma.version ? `${ma.version}` : 'running'
  if (ma.latestVersion && ma.version && ma.latestVersion !== ma.version) {
    return {
      tone: 'warn',
      text: `${version} · ${ma.latestVersion} is out${ma.autoUpdate ? ', installing by itself soon' : ''}`,
    }
  }
  return { tone: 'ok', text: `${version} · ${ma.playersAvailable} of ${ma.players} speakers reachable` }
}

// Shared by the restart button and the auto-update switch: post, and turn a 401 into
// "sign in again" like the other controls.
async function send(url: string, body: unknown, onSignedOut: () => void): Promise<string | null> {
  try {
    await postCommand(url, body)
    return null
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      onSignedOut()
      return 'Signed out (the API may have restarted). Sign in again under Settings → Controls.'
    }
    return err instanceof Error ? err.message : String(err)
  }
}

// Restart, with a second tap to confirm: it stops the music for about a minute.
export function RestartButton({ auth, labelId }: { auth: Auth; labelId?: string }) {
  const [stage, setStage] = useState<'idle' | 'confirm' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (stage !== 'confirm' && stage !== 'sent') return
    const timer = setTimeout(() => setStage('idle'), stage === 'confirm' ? 5_000 : 90_000)
    return () => clearTimeout(timer)
  }, [stage])

  async function click() {
    if (stage === 'idle') {
      setError(null)
      setStage('confirm')
      return
    }
    if (stage !== 'confirm') return
    setStage('sending')
    const problem = await send('/api/home/music-assistant/restart', undefined, auth.refresh)
    setError(problem)
    setStage(problem ? 'idle' : 'sent')
  }

  const label = { idle: 'Restart', confirm: 'Tap again to restart', sending: 'Restarting…', sent: 'Restarting, about a minute' }[stage]
  return (
    <span className="ma-restart">
      {error && <IssueIcon label="Why it didn't restart" message={error} />}
      <button
        type="button"
        className={stage === 'confirm' ? 'button' : 'button-quiet'}
        aria-labelledby={labelId}
        aria-label={labelId ? undefined : 'Restart Music Assistant'}
        disabled={stage === 'sending' || stage === 'sent'}
        onClick={() => void click()}
      >
        {label}
      </button>
    </span>
  )
}

// One line in the Music Assistant frame's header: how it is, and a Restart button
// when it's down (for anyone signed in).
export function MusicAssistantStatus({ ma, auth }: { ma: MusicAssistantInfo; auth: Auth }) {
  const health = maHealth(ma)
  const canControl = auth.controlsEnabled && auth.signedIn
  return (
    <span className={`ma-status is-${health.tone}`} role="status">
      <span className="ma-status-dot" aria-hidden="true" />
      <span className="ma-status-text">{health.text}</span>
      {health.tone === 'down' && canControl && <RestartButton auth={auth} />}
    </span>
  )
}

// Music settings: the add-on's auto-update and a restart. For the whole house: HA keeps
// the setting.
export function MusicAssistantSettings({ home, auth }: { home: Polled<HomeSummary>; auth: Auth }) {
  const ma = home.data?.musicAssistant
  if (!home.configured || !home.data) return null
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Music Assistant add-on</h2>
      {!ma ? (
        <p className="hint">
          Home Assistant has no Music Assistant add-on, so there&apos;s nothing to restart or update from here.
        </p>
      ) : (
        <>
          <Row
            title="Update by itself"
            description={
              <>
                Home Assistant installs new Music Assistant versions as soon as they&apos;re out. A big update can keep it down
                for a while and signs everyone out of it. Off: update it yourself in Home Assistant (Settings → Add-ons).
                {!canControl && ' Sign in (Settings → Controls) to change it.'}
              </>
            }
            control={(labelId) =>
              canControl ? (
                <AutoUpdateSwitch ma={ma} labelId={labelId} onSignedOut={auth.refresh} />
              ) : (
                <span className="text-faint">{ma.autoUpdate ? 'On' : 'Off'}</span>
              )
            }
          />
          <Row
            title="Restart Music Assistant"
            description={
              <>
                {maHealth(ma).text}. Restarting stops the music for about a minute; the speakers come back by themselves.
                {!canControl && ' Sign in (Settings → Controls) to restart it.'}
              </>
            }
            control={(labelId) => (canControl ? <RestartButton auth={auth} labelId={labelId} /> : null)}
          />
        </>
      )}
    </section>
  )
}

// Like the sun-lights switch: shows what HA reports, and waits after a tap until the
// next snapshot shows the change.
function AutoUpdateSwitch({ ma, labelId, onSignedOut }: { ma: MusicAssistantInfo; labelId: string; onSignedOut: () => void }) {
  const [pendingFrom, setPendingFrom] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const waiting = pendingFrom !== null && ma.autoUpdate === pendingFrom

  useEffect(() => {
    if (pendingFrom === null) return
    const timer = setTimeout(() => setPendingFrom(null), 15_000)
    return () => clearTimeout(timer)
  }, [pendingFrom])

  async function set(enabled: boolean) {
    setError(null)
    setPendingFrom(ma.autoUpdate)
    const problem = await send('/api/home/music-assistant/auto-update', { enabled }, onSignedOut)
    if (problem) {
      setPendingFrom(null)
      setError(problem)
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
        checked={ma.autoUpdate}
        disabled={waiting}
        onChange={(event) => void set(event.target.checked)}
      />
    </span>
  )
}
