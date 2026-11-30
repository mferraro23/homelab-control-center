import { useId, useState } from 'react'
import { type Auth } from '../auth'
import { EntityToggle } from '../components/EntityControls'
import { LightPanel } from '../components/LightPanel'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { type Device, integrationName, rgbCss, type Room, roomsFrom, stateLabel } from '../home'
import { type Polled } from '../live'
import { type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; home: Polled<HomeSummary>; auth: Auth }

// Home Assistant's lights, plugs, fans and toggle helpers, one card per room (the
// rooms you set in HA), one row per device with its main switch. A device's other
// switches (a Kasa plug's status LED) are under Settings → Device extras.
// Speakers are on the Music page.
function HomePage({ health, home, auth }: Props) {
  const rooms = roomsFrom(home.data?.entities ?? [])
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Home</h1>
          <p className="subtitle">
            Lights and plugs by room, live from Home Assistant.{' '}
            {auth.checked && !auth.controlsEnabled && 'Controls are turned off on the API.'}
            {auth.checked && auth.controlsEnabled && !auth.signedIn && (
              <>
                <a href="#/settings">Sign in under Settings</a> to use the switches.
              </>
            )}
          </p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Home Assistant" source={home} />
        </div>
      </header>

      <SourceMessage name="Home Assistant" source={home} />
      {home.data && rooms.length === 0 && (
        <p className="empty">
          Home Assistant has no lights, plugs, fans or toggle helpers yet. Add them in HA under Settings → Devices and
          services.
        </p>
      )}

      {home.updatedAt && rooms.length > 0 && (
        <div className="room-grid">
          {rooms.map((room) => (
            <RoomCard key={room.name} room={room} canControl={canControl} onSignedOut={auth.refresh} />
          ))}
        </div>
      )}
    </>
  )
}

function RoomCard({ room, canControl, onSignedOut }: { room: Room; canControl: boolean; onSignedOut: () => void }) {
  const headingId = `room-${room.name.replace(/\W+/g, '-')}`
  return (
    <section className="room-card" aria-labelledby={headingId}>
      <header className="room-head">
        <h2 id={headingId}>{room.name}</h2>
        <span className="num text-faint">
          {room.onCount} of {room.devices.length} on
        </span>
      </header>
      <ul className="device-list">
        {room.devices.map((device) => (
          <DeviceRow key={device.key} device={device} canControl={canControl} onSignedOut={onSignedOut} />
        ))}
      </ul>
    </section>
  )
}

function DeviceRow({ device, canControl, onSignedOut }: { device: Device; canControl: boolean; onSignedOut: () => void }) {
  const { primary } = device
  const [open, setOpen] = useState(false)
  const unavailable = primary.state === 'unavailable'
  const on = primary.state === 'on'
  const meta = [integrationName(device), primary.detail].filter(Boolean).join(' · ')
  const light = primary.light
  // Worth a panel only if there's more to set than on/off.
  const adjustable = light !== null && (light.canDim || light.canColor || light.canWhite || light.effects.length > 0)
  const panelId = useId()

  return (
    <li className={`device ${unavailable ? 'device-attn' : ''}`}>
      <div className="device-main">
        {/* When a color light is on, its dot shows the color it's set to. */}
        <i
          className={`dot ${on ? 'dot-ok' : unavailable ? 'dot-warn' : ''}`}
          style={on && light?.rgb ? { background: rgbCss(light.rgb) } : undefined}
          aria-hidden="true"
        />
        <div className="device-text">
          <span className="device-name">{device.name}</span>
          {meta && <span className="device-meta">{meta}</span>}
        </div>
        {canControl && !unavailable && adjustable && (
          <button
            type="button"
            className={`icon-button icon-button-quiet ${open ? 'is-open' : ''}`}
            aria-label={`${open ? 'Hide' : 'Show'} ${device.name} color and brightness`}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((wasOpen) => !wasOpen)}
          >
            <ChevronIcon />
          </button>
        )}
        {canControl && !unavailable ? (
          <EntityToggle entity={primary} label={device.name} onSignedOut={onSignedOut} />
        ) : (
          <span className={`device-state ${unavailable ? 'text-warn' : 'text-faint'}`}>{stateLabel(primary.state)}</span>
        )}
      </div>
      {open && canControl && light && (
        <div id={panelId}>
          <LightPanel entity={primary} light={light} onSignedOut={onSignedOut} />
        </div>
      )}
    </li>
  )
}

function ChevronIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3.5 5.5 7 9l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default HomePage
