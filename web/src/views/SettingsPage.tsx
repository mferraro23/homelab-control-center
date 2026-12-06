import { useId, useState } from 'react'
import { type Auth } from '../auth'
import Row from '../components/SettingRow'
import {
  DEFAULT_ACCENT,
  DEFAULT_NAV_ORDER,
  NAV_LABELS,
  type NavPage,
  type Settings,
  hexColorFrom,
  timeFrom,
} from '../settings'
import { wakeLockSupported } from '../useWakeLock'

type Props = {
  settings: Settings
  layoutLockedByUrl: boolean
  wakeLockHeld: boolean
  update: (changes: Partial<Settings>) => void
  reset: () => void
  auth: Auth
}

// What applies to the whole dashboard on this device, plus the sign-in. Settings that
// only matter on one page live folded up at the bottom of that page (Home, Music,
// Uptime) or in its own setup view (Sports → Setup).
function SettingsPage({ settings, layoutLockedByUrl, wakeLockHeld, update, reset, auth }: Props) {
  const boardUrl = `${window.location.origin}${window.location.pathname}?layout=board`

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="subtitle">
            For the whole dashboard on this device. Settings for one page are on that page: at the bottom of Home,
            Music and Uptime, and under Setup on Sports.
          </p>
        </div>
      </header>

      <h2 className="settings-group">This device</h2>
      <p className="settings-group-note">Saved in this browser, so each device can be set up differently.</p>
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
      </div>

      <h2 className="settings-group">Account</h2>
      <p className="settings-group-note">The password that lets this browser use switches and controls.</p>
      <div className="settings-grid">
        <ControlsSettings auth={auth} />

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
  // Set once and forgotten, so it starts folded.
  return (
    <details className="settings-section settings-fold">
      <summary className="eyebrow">Sidebar order</summary>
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
    </details>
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

  // Folded once signed in; open while there's something to do.
  const needsAction = auth.checked && auth.controlsEnabled && !auth.signedIn
  return (
    <details className="settings-section settings-fold" open={needsAction}>
      <summary className="eyebrow">
        Controls{auth.checked && auth.controlsEnabled && (auth.signedIn ? ' · signed in' : ' · signed out')}
      </summary>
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
    </details>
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
