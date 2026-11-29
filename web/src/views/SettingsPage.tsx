import { useId } from 'react'
import { type Settings } from '../settings'
import { wakeLockSupported } from '../useWakeLock'

type Props = {
  settings: Settings
  layoutLockedByUrl: boolean
  wakeLockHeld: boolean
  update: (changes: Partial<Settings>) => void
  reset: () => void
}

function SettingsPage({ settings, layoutLockedByUrl, wakeLockHeld, update, reset }: Props) {
  const boardUrl = `${window.location.origin}${window.location.pathname}?layout=board`

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="subtitle">Saved in this browser, so each device can be set up differently.</p>
        </div>
      </header>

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
        <h2 className="eyebrow">Data</h2>
        <Row
          title="Refresh every"
          description="How often the dashboard asks the API for new numbers. Phase 4 replaces this with live push updates."
          control={(labelId) => (
            <Segmented
              labelId={labelId}
              value={settings.refreshSeconds}
              options={[
                { value: 5, label: '5 s' },
                { value: 10, label: '10 s' },
                { value: 30, label: '30 s' },
                { value: 60, label: '1 min' },
              ]}
              onChange={(refreshSeconds) => update({ refreshSeconds })}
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
      </section>

      <button type="button" className="button-quiet" onClick={reset}>
        Reset to defaults
      </button>
    </>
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
