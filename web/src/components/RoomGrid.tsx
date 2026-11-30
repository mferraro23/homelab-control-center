import { useId, useState } from 'react'
import { type Device, integrationName, rgbCss, type Room, stateLabel } from '../home'
import { EntityToggle } from './EntityControls'
import { LightPanel } from './LightPanel'

// One card per room, one row per device, each with its main switch and (for color
// lights) a panel for brightness, color, white and effects. Used by the Home page
// and the status board's Home tab.
function RoomGrid({ rooms, canControl, onSignedOut }: { rooms: Room[]; canControl: boolean; onSignedOut: () => void }) {
  return (
    <div className="room-grid">
      {rooms.map((room) => (
        <RoomCard key={room.name} room={room} canControl={canControl} onSignedOut={onSignedOut} />
      ))}
    </div>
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

export default RoomGrid
