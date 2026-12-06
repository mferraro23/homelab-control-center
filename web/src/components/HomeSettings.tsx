import { type Auth } from '../auth'
import { EntityToggle } from './EntityControls'
import Row from './SettingRow'
import { SunLightsSwitch } from './SunLights'
import { roomsFrom, stateLabel } from '../home'
import { type Polled } from '../live'
import { formatTime } from '../sun'
import { type HomeSummary } from '../types/Snapshot'

// Home page settings (were on the Settings page): lights following the sun, and
// devices' extra switches.

// "Lights follow the sun": turns the Home Assistant automations behind it on or off.
// For the whole house, not this device: HA keeps the setting.
export function SunLightsSettings({ home, auth, clock }: { home: Polled<HomeSummary>; auth: Auth; clock: '12h' | '24h' }) {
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
                {!canControl && ' Sign in (Settings → Controls) to change it.'}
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

// A device's secondary switches, like the status LED on a Kasa plug. Rarely used, so
// they sit in the Home page's folded-up settings rather than among the rooms. They change the real device
// (through Home Assistant), so they need the same sign-in as the Home page switches.
export function DeviceExtras({ home, auth }: { home: Polled<HomeSummary>; auth: Auth }) {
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
        Assistant{canControl ? '.' : ', so sign in (Settings → Controls) to use them.'}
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
