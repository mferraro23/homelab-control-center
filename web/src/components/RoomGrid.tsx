import { useId, useState } from 'react'
import { type Device, integrationName, rgbCss, type Room, type RoomKind, roomGlow, roomKind, stateLabel } from '../home'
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
        <RoomIcon room={room} />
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

// The round room icon: glows in the colour of the room's lights (see .room-icon).
function RoomIcon({ room }: { room: Room }) {
  const glow = roomGlow(room)
  const state = glow ? 'is-on is-lit' : room.onCount > 0 ? 'is-on' : ''
  return (
    <span
      className={`room-icon ${state}`}
      style={glow ? ({ '--glow': glow } as React.CSSProperties) : undefined}
      aria-hidden="true"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {ROOM_PATHS[roomKind(room.name)]}
      </svg>
    </span>
  )
}

const ROOM_PATHS: Record<RoomKind, React.ReactNode> = {
  bedroom: (
    <>
      <path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7" />
      <path d="M3 14h18" />
      <path d="M7 9V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
    </>
  ),
  living: (
    <>
      <path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3" />
      <path d="M2 11h20v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5z" />
    </>
  ),
  office: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  kitchen: (
    <>
      <path d="M6 3v8a2 2 0 0 0 2 2v8" />
      <path d="M10 3v8M6 7h4" />
      <path d="M17 21V3c-2 1-3 4-3 8h3" />
    </>
  ),
  other: (
    <>
      <path d="M3 10.5L12 3l9 7.5" />
      <path d="M5 9.5V20h14V9.5" />
    </>
  ),
}

function ChevronIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3.5 5.5 7 9l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default RoomGrid
