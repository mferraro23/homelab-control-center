import { useState } from 'react'
import { ApiError, postCommand } from '../api'
import { type Settings } from '../settings'
import { type TvTarget } from '../sports'
import { type HomeSummary } from '../types/Snapshot'

// Asks Home Assistant to open the link in the TV's browser (see OpenUrlAsync in
// HomeAssistantConnector.cs). Needs the controls sign-in, like the light switches.
export function PlayOnTvButton({ tv, url, big = false }: { tv: TvTarget; url: string; big?: boolean }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | { error: string }>('idle')
  const canControl = tv.auth.controlsEnabled && tv.auth.signedIn

  if (!canControl) {
    return (
      <a className={big ? 'button-quiet play-tv-signin' : 'play-tv-signin'} href="#/settings">
        Sign in to play on TV
      </a>
    )
  }

  async function play() {
    setState('sending')
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(tv.entityId)}/open-url`, { url, app: tv.app })
      setState('sent')
      setTimeout(() => setState('idle'), 4000)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) tv.auth.refresh()
      setState({ error: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <span className="play-tv">
      <button
        type="button"
        className={big ? 'button play-tv-big' : 'button-quiet play-tv-button'}
        disabled={state === 'sending'}
        onClick={() => void play()}
      >
        {state === 'sending' ? 'Sending…' : state === 'sent' ? 'Sent to the TV' : 'Play on TV'}
      </button>
      {typeof state === 'object' && (
        <span className="text-warn play-tv-error" role="alert">
          {state.error}
        </span>
      )}
    </span>
  )
}

// Sports → Setup: pick the TV and, if not Silk, its browser app.
export function PlayOnTvSettings({
  home,
  settings,
  update,
}: {
  home: HomeSummary | null
  settings: Settings
  update: (changes: Partial<Settings>) => void
}) {
  const players = (home?.entities ?? [])
    .filter((e) => e.domain === 'media_player')
    // Android/Fire TVs first: only those can open links.
    .sort((a, b) => Number(b.integration === 'androidtv') - Number(a.integration === 'androidtv') || a.name.localeCompare(b.name))
  const known = settings.tvPlayer === null || players.some((p) => p.entityId === settings.tvPlayer)

  return (
    <section className="sports-setup-section" aria-labelledby="play-tv-heading">
      <h2 id="play-tv-heading" className="eyebrow">
        Play on TV
      </h2>
      <p className="hint">
        Adds a Play on TV button next to Watch: Home Assistant opens the game&apos;s link in the TV&apos;s browser, so
        nothing has to be cast. Needs the TV in Home Assistant through its <b>Android Debug Bridge</b> integration
        (Fire TV and Android TV), and the controls sign-in. Saved in this browser.
      </p>
      <div className="play-tv-settings">
        <label className="play-tv-field">
          <span className="setting-title">TV</span>
          <select
            className="text-input"
            value={settings.tvPlayer ?? ''}
            onChange={(e) => update({ tvPlayer: e.target.value || null })}
          >
            <option value="">Off</option>
            {!known && settings.tvPlayer && <option value={settings.tvPlayer}>{settings.tvPlayer} (not found)</option>}
            {players.map((p) => (
              <option key={p.entityId} value={p.entityId}>
                {p.name}
                {p.integration === 'androidtv' ? ' · Android TV' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="play-tv-field">
          <span className="setting-title">Browser app</span>
          <input
            className="text-input"
            placeholder="com.amazon.cloud9 (Silk)"
            value={settings.tvBrowser}
            onChange={(e) => update({ tvBrowser: e.target.value })}
          />
        </label>
      </div>
      {home && players.length === 0 && <p className="hint">Home Assistant has no media players yet.</p>}
    </section>
  )
}
