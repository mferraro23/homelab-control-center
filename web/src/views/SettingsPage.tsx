import { useId, useState } from 'react'
import { type Auth } from '../auth'
import { EntityToggle } from '../components/EntityControls'
import { SunLightsSwitch } from '../components/SunLights'
import { roomsFrom, stateLabel } from '../home'
import { type Polled } from '../live'
import { monitorLabel } from '../services'
import { LINK_TOKENS, type StreamSite, type TeamCodes, gameLink, newSite, sampleGame } from '../sports'
import { formatTime } from '../sun'
import {
  DEFAULT_ACCENT,
  DEFAULT_NAV_ORDER,
  NAV_LABELS,
  type NavPage,
  type Settings,
  hexColorFrom,
  timeFrom,
} from '../settings'
import { type HomeSummary, type UptimeSummary } from '../types/Snapshot'
import { wakeLockSupported } from '../useWakeLock'

type Props = {
  settings: Settings
  layoutLockedByUrl: boolean
  wakeLockHeld: boolean
  update: (changes: Partial<Settings>) => void
  reset: () => void
  uptime: Polled<UptimeSummary> // every monitor, including hidden ones
  home: Polled<HomeSummary>
  auth: Auth
}

function SettingsPage({ settings, layoutLockedByUrl, wakeLockHeld, update, reset, uptime, auth, home }: Props) {
  const boardUrl = `${window.location.origin}${window.location.pathname}?layout=board`

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="subtitle">Saved in this browser, so each device can be set up differently.</p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="settings-section">
          <h2 className="eyebrow">Display</h2>

          <Row
            title="Layout"
            description={
              <>
                The admin table for a laptop or phone; the status board for a wall-mounted tablet.
                {layoutLockedByUrl && (
                  <span className="text-warn"> This page was opened with ?layout= in the address, which overrides this.</span>
                )}
              </>
            }
            control={(labelId) => (
              <Segmented
                labelId={labelId}
                value={settings.layout}
                options={[
                  { value: 'admin', label: 'Admin table' },
                  { value: 'board', label: 'Status board' },
                ]}
                onChange={(layout) => update({ layout })}
              />
            )}
          >
            <p className="hint">
              For a kiosk browser that forgets settings, bookmark:
              <code className="url">{boardUrl}</code>
            </p>
          </Row>

          <Row
            title="Theme"
            description="System follows your device's light or dark setting."
            control={(labelId) => (
              <Segmented
                labelId={labelId}
                value={settings.theme}
                options={[
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                  { value: 'system', label: 'System' },
                ]}
                onChange={(theme) => update({ theme })}
              />
            )}
          />

          <Row
            title="Accent colour"
            description="Highlights across the dashboard: page tags, Pi-hole's query count and feed, buttons and the tab icon's dot."
            control={(labelId) => (
              <AccentPicker labelId={labelId} value={settings.accentColor} onChange={(accentColor) => update({ accentColor })} />
            )}
          />

          <Row
            title="Clock"
            description="Shown on the status board."
            control={(labelId) => (
              <Segmented
                labelId={labelId}
                value={settings.clock}
                options={[
                  { value: '12h', label: '12-hour' },
                  { value: '24h', label: '24-hour' },
                ]}
                onChange={(clock) => update({ clock })}
              />
            )}
          />
        </section>

        <section className="settings-section">
          <h2 className="eyebrow">Wall display</h2>
          <Row
            title="Keep screen awake"
            description={
              wakeLockSupported
                ? wakeLockHeld
                  ? 'On: this screen will stay awake while the dashboard is open.'
                  : 'Stops the screen from sleeping while the dashboard is open.'
                : 'Needs HTTPS. Browsers only allow this on secure pages, so it will work once dash.lan has a certificate (Phase 3 add-on).'
            }
            control={(labelId) => (
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby={labelId}
                checked={settings.keepAwake && wakeLockSupported}
                disabled={!wakeLockSupported}
                onChange={(event) => update({ keepAwake: event.target.checked })}
              />
            )}
          />
          <Row
            title="Night mode"
            description="On the status board, shows a dim clock on black during these hours, so the tablet doesn't light up the room. Tap the screen to see the board for 2 minutes. The moon button on the board starts night mode right away."
            control={(labelId) => (
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby={labelId}
                checked={settings.nightMode}
                onChange={(event) => update({ nightMode: event.target.checked })}
              />
            )}
          />
          {settings.nightMode && (
            <Row
              title="Night hours"
              description="Local time on this device. It can run past midnight."
              control={(labelId) => (
                <span className="time-range" role="group" aria-labelledby={labelId}>
                  <input
                    type="time"
                    className="text-input"
                    aria-label="Night starts"
                    value={settings.nightStart}
                    onChange={(event) => {
                      const nightStart = timeFrom(event.target.value)
                      if (nightStart) update({ nightStart })
                    }}
                  />
                  <span className="time-range-to">to</span>
                  <input
                    type="time"
                    className="text-input"
                    aria-label="Night ends"
                    value={settings.nightEnd}
                    onChange={(event) => {
                      const nightEnd = timeFrom(event.target.value)
                      if (nightEnd) update({ nightEnd })
                    }}
                  />
                </span>
              )}
            />
          )}
        </section>

        <SidebarSettings order={settings.navOrder} update={update} />

        <ControlsSettings auth={auth} />

        <MonitorSettings uptime={uptime} hidden={settings.hiddenMonitors} update={update} />

        <SunLightsSettings home={home} auth={auth} clock={settings.clock} />

        <DeviceExtras home={home} auth={auth} />

        <MusicSettings url={settings.musicAssistantUrl} update={update} />

        <SportsSettings sites={settings.streamSites} codes={settings.teamCodes} update={update} />
      </div>

      <button type="button" className="button-quiet" onClick={reset}>
        Reset to defaults
      </button>
    </>
  )
}

// The sidebar's order, with buttons: works on touch screens and with the keyboard,
// where dragging in the sidebar doesn't. The top page is what "/" opens.
function SidebarSettings({ order, update }: { order: NavPage[]; update: (changes: Partial<Settings>) => void }) {
  const move = (index: number, by: -1 | 1) => {
    const next = [...order]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    update({ navOrder: next })
  }
  const isDefault = order.join() === DEFAULT_NAV_ORDER.join()
  return (
    <section className="settings-section">
      <h2 className="eyebrow">Sidebar</h2>
      <p className="hint">
        Drag pages in the sidebar to reorder them, or use the arrows here. The top one opens when you go to the
        dashboard&apos;s address. Saved in this browser.
      </p>
      <ol className="order-list">
        {order.map((page, index) => (
          <li key={page} className="order-item">
            <span className="order-num num">{index + 1}</span>
            <span className="order-name">{NAV_LABELS[page]}</span>
            <button
              type="button"
              className="icon-button icon-button-quiet"
              aria-label={`Move ${NAV_LABELS[page]} up`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="icon-button icon-button-quiet"
              aria-label={`Move ${NAV_LABELS[page]} down`}
              disabled={index === order.length - 1}
              onClick={() => move(index, 1)}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
      {!isDefault && (
        <button type="button" className="button-quiet" onClick={() => update({ navOrder: DEFAULT_NAV_ORDER })}>
          Default order
        </button>
      )}
    </section>
  )
}

// Sign in to use the controls (light switches). The sign-in is a cookie for this
// browser only, so the wall tablet and your phone each sign in once. Viewing never
// needs it. Not part of "Reset to defaults": that's for display settings.
function ControlsSettings({ auth }: { auth: Auth }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const passwordId = useId()

  async function signIn(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    const problem = await auth.signIn(password)
    setBusy(false)
    setError(problem)
    if (!problem) setPassword('')
  }

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Controls</h2>
      {!auth.checked && <p className="hint">Checking…</p>}
      {auth.checked && !auth.controlsEnabled && (
        <p className="hint">
          Controls are turned off: the API has no password set (Auth__Password). See docs/phase-4-guide.md.
        </p>
      )}
      {auth.checked && auth.controlsEnabled && auth.signedIn && (
        <Row
          title="Signed in"
          description="This browser can use the light switches on the Home page. Stays signed in for 30 days of not being used."
          control={() => (
            <button type="button" className="button-quiet" onClick={() => void auth.signOut()}>
              Sign out
            </button>
          )}
        />
      )}
      {auth.checked && auth.controlsEnabled && !auth.signedIn && (
        <form className="signin" onSubmit={(event) => void signIn(event)}>
          <label htmlFor={passwordId} className="setting-title">
            Dashboard password
          </label>
          <p className="setting-description">
            Needed to switch lights from the Home page. Viewing works without it.
          </p>
          <div className="signin-row">
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              className="text-input"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button type="submit" className="button" disabled={busy || password === ''}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
          {error && (
            <p className="text-warn" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  )
}

// A device's secondary switches, like the status LED on a Kasa plug. Rarely used, so
// they live here instead of cluttering the Home page. They change the real device
// (through Home Assistant), so they need the same sign-in as the Home page switches.
function DeviceExtras({ home, auth }: { home: Polled<HomeSummary>; auth: Auth }) {
  const devices = roomsFrom(home.data?.entities ?? [])
    .flatMap((room) => room.devices)
    .filter((device) => device.extras.length > 0)
  if (devices.length === 0) return null
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Device extras</h2>
      <p className="hint">
        Extra switches some devices have, like the status light on a smart plug. They change the real device in Home
        Assistant{canControl ? '.' : ', so sign in above to use them.'}
      </p>
      {devices.flatMap((device) =>
        device.extras.map(({ entity, label }) => (
          <Row
            key={entity.entityId}
            title={`${device.name}: ${label}`}
            description={device.area ?? 'No room'}
            control={() =>
              canControl && entity.state !== 'unavailable' ? (
                <EntityToggle entity={entity} label={`${device.name} ${label}`} onSignedOut={auth.refresh} />
              ) : (
                <span className="text-faint">{stateLabel(entity.state)}</span>
              )
            }
          />
        )),
      )}
    </section>
  )
}

// "Lights follow the sun": turns the Home Assistant automations behind it on or off.
// For the whole house, not this device: HA keeps the setting.
function SunLightsSettings({ home, auth, clock }: { home: Polled<HomeSummary>; auth: Auth; clock: '12h' | '24h' }) {
  const sun = home.data?.sun
  if (!home.configured || !home.data) return null
  const canControl = auth.controlsEnabled && auth.signedIn
  const automations = sun?.automations ?? []

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Lights follow the sun</h2>
      {automations.length === 0 ? (
        <p className="hint">
          Not set up: Home Assistant has no automations whose ID starts with <code>automation.sun_</code>. Add them with{' '}
          <code>docs/sun-lights-guide.md</code>, and they show up here to turn on and off.
        </p>
      ) : (
        <>
          <Row
            title="Lights follow the sun"
            description={
              <>
                For the whole house: Home Assistant runs the schedule, and this turns it on or off.
                {sun?.nextSetting ? (
                  <> Next sunset {formatTime(sun.nextSetting, clock)}.</>
                ) : (
                  <> Add Home Assistant's Sun integration to see sunset times here.</>
                )}
                {!canControl && ' Sign in above to change it.'}
              </>
            }
            control={(labelId) =>
              canControl && sun ? (
                <SunLightsSwitch sun={sun} labelId={labelId} onSignedOut={auth.refresh} />
              ) : (
                <span className="text-faint">{automations.some((a) => a.enabled) ? 'On' : 'Off'}</span>
              )
            }
          />
          <ul className="sun-list">
            {automations.map((a) => (
              <li key={a.entityId}>
                <span>{a.name}</span>
                <span className="text-faint">
                  {!a.enabled
                    ? 'off'
                    : a.lastTriggered
                      ? `last ran ${new Date(a.lastTriggered).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${formatTime(a.lastTriggered, clock)}`
                      : 'not run yet'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

// Where the Music page finds Music Assistant's own app. https://music.lan is the
// route in cluster/music-assistant/; change it if you serve it elsewhere.
function MusicSettings({ url, update }: { url: string; update: (changes: Partial<Settings>) => void }) {
  const [draft, setDraft] = useState(url)
  const valid = /^https?:\/\/\S+$/.test(draft)
  return (
    <section className="settings-section">
      <h2 className="eyebrow">Music</h2>
      <Row
        title="Music Assistant address"
        description={
          <>
            Shown under the now-playing bar on the Music page. Use https: a plain http address won&apos;t load inside
            the HTTPS dashboard.{!valid && <span className="text-warn"> Enter an address starting with https://.</span>}
          </>
        }
        control={(labelId) => (
          <input
            className="text-input"
            aria-labelledby={labelId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => (valid ? update({ musicAssistantUrl: draft.trim() }) : setDraft(url))}
          />
        )}
      />
    </section>
  )
}

// The streaming sites a game on the Sports page can be opened on. Each game's link
// is the base address plus the path, with {tokens} filled in from the game; the
// preview shows what a Knicks at Suns game tonight would link to.
function SportsSettings({
  sites,
  codes,
  update,
}: {
  sites: StreamSite[]
  codes: TeamCodes
  update: (changes: Partial<Settings>) => void
}) {
  const sample = sampleGame()
  const change = (id: string, changes: Partial<StreamSite>) =>
    update({ streamSites: sites.map((site) => (site.id === id ? { ...site, ...changes } : site)) })

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Sports</h2>
      <p className="hint">
        Streaming sites for the Sports page. Name a site after the service ESPN lists (Peacock, ESPN+, Prime Video) and
        it&apos;s marked “Airing here” on that service&apos;s games. In the path, these fill in from the game:
      </p>
      <ul className="token-list">
        {LINK_TOKENS.map(({ token, example }) => (
          <li key={token}>
            <code>{token}</code> → {example}
          </li>
        ))}
        <li>
          A league or team code wrong for your sites? Fix it on <a href="#/sports/teams">Sports → Codes</a>.
        </li>
        <li>
          Add <code>:3</code> to keep the first 3 letters: <code>{'{awayCity:3}-{homeName:3}'}</code> → new-sun
        </li>
      </ul>

      {sites.length > 0 && (
        <ul className="site-list">
          {sites.map((site) => {
            const preview = gameLink(site, sample, codes)
            return (
              <li key={site.id} className="site-item">
                <input
                  className="text-input"
                  aria-label="Site name"
                  placeholder="Name"
                  value={site.name}
                  onChange={(event) => change(site.id, { name: event.target.value })}
                />
                <input
                  className="text-input"
                  aria-label={`${site.name || 'Site'} base address`}
                  placeholder="https://example.tv/watch"
                  inputMode="url"
                  value={site.baseUrl}
                  onChange={(event) => change(site.id, { baseUrl: event.target.value })}
                />
                <input
                  className="text-input"
                  aria-label={`${site.name || 'Site'} path`}
                  placeholder="{date}/{away}-{home}"
                  value={site.path}
                  onChange={(event) => change(site.id, { path: event.target.value })}
                />
                <button
                  type="button"
                  className="button-quiet site-remove"
                  aria-label={`Remove ${site.name || 'this site'}`}
                  onClick={() => update({ streamSites: sites.filter((s) => s.id !== site.id) })}
                >
                  Remove
                </button>
                <code className="site-preview">
                  {preview ?? 'Enter a base address starting with https://'}
                </code>
              </li>
            )
          })}
        </ul>
      )}
      <button type="button" className="button-quiet" onClick={() => update({ streamSites: [...sites, newSite()] })}>
        Add a streaming site
      </button>
    </section>
  )
}

// Which Uptime Kuma monitors this device shows. Hiding one here only affects the
// dashboard on this device: it disappears from the Uptime page, the "Services up"
// count and "Needs attention". Kuma keeps monitoring it and alerting as before.
function MonitorSettings({
  uptime,
  hidden,
  update,
}: {
  uptime: Polled<UptimeSummary>
  hidden: number[]
  update: (changes: Partial<Settings>) => void
}) {
  const monitors = uptime.data?.monitors ?? []
  const setShown = (id: number, shown: boolean) =>
    update({ hiddenMonitors: shown ? hidden.filter((h) => h !== id) : [...hidden, id] })

  return (
    <section className="settings-section">
      <h2 className="eyebrow">Uptime monitors</h2>
      {!uptime.configured && <p className="hint">Uptime Kuma isn't set up on the API yet.</p>}
      {uptime.configured && !uptime.data && <p className="hint">Loading monitors…</p>}
      {uptime.data && monitors.length === 0 && (
        <p className="hint">The status page has no monitors. Add some to it in Uptime Kuma.</p>
      )}
      {monitors.length > 0 && (
        <>
          <p className="hint">
            Hidden monitors only disappear from this device&apos;s dashboard. Uptime Kuma still checks them and still
            sends its alerts. Only monitors on Kuma&apos;s “{uptime.data?.title}” status page are listed: add others to
            that page in Kuma to see them here.
          </p>
          {monitors.map((monitor) => (
            <Row
              key={monitor.id}
              title={monitor.name}
              description={`${monitor.group ? `${monitor.group} · ` : ''}${monitorLabel(monitor)}`}
              control={(labelId) => (
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  aria-labelledby={labelId}
                  checked={!hidden.includes(monitor.id)}
                  onChange={(event) => setShown(monitor.id, event.target.checked)}
                />
              )}
            />
          ))}
          {hidden.length > 0 && (
            <button type="button" className="button-quiet" onClick={() => update({ hiddenMonitors: [] })}>
              Show all monitors
            </button>
          )}
        </>
      )}
    </section>
  )
}

// One setting: title and description on the left, the control on the right.
// The title's id labels the control, so screen readers announce "Layout, radio group".
function Row({
  title,
  description,
  control,
  children,
}: {
  title: string
  description: React.ReactNode
  control: (labelId: string) => React.ReactNode
  children?: React.ReactNode
}) {
  const labelId = useId()
  return (
    <div className="setting">
      <div className="setting-text">
        <div id={labelId} className="setting-title">
          {title}
        </div>
        <p className="setting-description">{description}</p>
        {children}
      </div>
      <div className="setting-control">{control(labelId)}</div>
    </div>
  )
}

// Preset accents, chosen to read well on both the dark and light themes. null is the
// built-in violet (which has its own slightly darker shade in the light theme).
const ACCENTS: { value: string | null; label: string; swatch: string }[] = [
  { value: null, label: 'Violet (default)', swatch: DEFAULT_ACCENT },
  { value: '#60a5fa', label: 'Blue', swatch: '#60a5fa' },
  { value: '#2dd4bf', label: 'Teal', swatch: '#2dd4bf' },
  { value: '#4ade80', label: 'Green', swatch: '#4ade80' },
  { value: '#fbbf24', label: 'Amber', swatch: '#fbbf24' },
  { value: '#fb923c', label: 'Orange', swatch: '#fb923c' },
  { value: '#f472b6', label: 'Pink', swatch: '#f472b6' },
]

// Swatches for the presets, plus the browser's own colour picker for anything else.
// Built from radio inputs like Segmented, so arrow keys and screen readers work.
function AccentPicker({
  labelId,
  value,
  onChange,
}: {
  labelId: string
  value: string | null
  onChange: (value: string | null) => void
}) {
  const name = useId()
  const custom = value !== null && !ACCENTS.some((a) => a.value === value)
  return (
    <div className="accent-picker" role="radiogroup" aria-labelledby={labelId}>
      {ACCENTS.map((accent) => (
        <label
          key={accent.label}
          className={`accent-swatch ${accent.value === value ? 'selected' : ''}`}
          style={{ '--swatch': accent.swatch } as React.CSSProperties}
          title={accent.label}
        >
          <input type="radio" name={name} checked={accent.value === value} onChange={() => onChange(accent.value)} />
          <span className="sr-only">{accent.label}</span>
        </label>
      ))}
      <label className={`accent-swatch accent-custom ${custom ? 'selected' : ''}`} title="Any colour">
        <input
          type="color"
          value={value ?? DEFAULT_ACCENT}
          onChange={(event) => onChange(hexColorFrom(event.target.value))}
          aria-label="Pick any colour"
        />
      </label>
    </div>
  )
}

// A row of buttons where exactly one is selected. Built from real radio inputs,
// so arrow keys move between options and screen readers know it's a choice.
function Segmented<T extends string | number>({
  labelId,
  value,
  options,
  onChange,
}: {
  labelId: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <div className="segmented" role="radiogroup" aria-labelledby={labelId}>
      {options.map((option) => (
        <label key={String(option.value)} className={option.value === value ? 'selected' : undefined}>
          <input
            type="radio"
            name={name}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  )
}

export default SettingsPage
