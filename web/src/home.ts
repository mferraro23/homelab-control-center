import { type HomeEntity } from './types/Snapshot'

// Shaping Home Assistant's entities for the Home and Music pages (the same role
// cluster.ts plays for nodes).

// What the Home page shows and can switch. Mirrors HomeAssistantConnector.ToggleDomains.
export const CONTROL_DOMAINS = ['light', 'switch', 'fan', 'input_boolean']

// The Automations list: Home Assistant scenes and scripts. Mirrors HomeAssistantConnector.SceneDomains.
export const SCENE_DOMAINS = ['scene', 'script']

// The Automations list, alphabetical. Hide one in HA (Settings → Entities → ⚙ → Visible
// off) and it disappears here too, which is how to keep helper scripts out of the list.
export function automationsFrom(entities: HomeEntity[]): HomeEntity[] {
  return entities
    .filter((e) => SCENE_DOMAINS.includes(e.domain) && e.state !== 'unavailable')
    .sort((a, b) => a.name.localeCompare(b.name))
}

// One physical thing: a plug, a bulb, a light strip. Some devices have more than one
// switch (a Kasa plug also has one for its status LED): the main one is `primary`,
// the rest are `extras`, shown smaller underneath.
export type Device = {
  key: string
  name: string
  area: string | null
  integration: string | null
  primary: HomeEntity
  extras: { entity: HomeEntity; label: string }[]
}

export type Room = { name: string; devices: Device[]; onCount: number }

const OTHER_ROOM = 'Other'

// Rooms in alphabetical order, "Other" (no room set in HA) last. Within a room,
// one entry per device, alphabetical. Media players are left out: they're on the Music page.
export function roomsFrom(entities: HomeEntity[]): Room[] {
  const devices = new Map<string, HomeEntity[]>()
  for (const entity of entities.filter((e) => CONTROL_DOMAINS.includes(e.domain))) {
    const key = entity.deviceId ?? entity.entityId
    devices.set(key, [...(devices.get(key) ?? []), entity])
  }

  const rooms = new Map<string, Device[]>()
  for (const [key, members] of devices) {
    const device = toDevice(key, members)
    const room = device.area ?? OTHER_ROOM
    rooms.set(room, [...(rooms.get(room) ?? []), device])
  }

  return [...rooms]
    .map(([name, list]) => ({
      name,
      devices: list.sort((a, b) => a.name.localeCompare(b.name)),
      onCount: list.filter((d) => d.primary.state === 'on').length,
    }))
    .sort((a, b) =>
      a.name === OTHER_ROOM ? 1 : b.name === OTHER_ROOM ? -1 : a.name.localeCompare(b.name),
    )
}

function toDevice(key: string, members: HomeEntity[]): Device {
  const first = members[0]
  const name = first.deviceName ?? first.name
  // The main switch: a light if there is one, else the entity named like the device,
  // else the shortest ID ("switch.lamp" over "switch.lamp_led").
  const primary =
    members.find((e) => e.domain === 'light') ??
    members.find((e) => e.name === name) ??
    [...members].sort((a, b) => a.entityId.length - b.entityId.length)[0]
  return {
    key,
    name,
    area: first.area,
    integration: first.integration,
    primary,
    extras: members
      .filter((e) => e !== primary)
      .map((entity) => ({ entity, label: extraLabel(entity.name, name) })),
  }
}

// "Bedroom Floor Lamp LED" on the "Bedroom Floor Lamp" device → "LED".
function extraLabel(entityName: string, deviceName: string): string {
  return entityName.toLowerCase().startsWith(deviceName.toLowerCase())
    ? entityName.slice(deviceName.length).trim() || entityName
    : entityName
}

// Music Assistant's players. HA also has a Google Cast entity for most of the same
// speakers; Music Assistant's are the ones to play music through, so only those are
// shown. If HA didn't say which integration made what, show every media player.
export function musicPlayers(entities: HomeEntity[]): HomeEntity[] {
  const players = entities.filter((e) => e.domain === 'media_player')
  const knowsIntegrations = players.some((e) => e.integration !== null)
  const shown = knowsIntegrations ? players.filter((e) => e.integration === 'music_assistant') : players
  const order = (e: HomeEntity) => (e.state === 'playing' ? 0 : e.state === 'paused' ? 1 : 2)
  return shown.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name))
}

const INTEGRATION_NAMES: Record<string, string> = {
  tplink: 'TP-Link Kasa',
  govee_light_local: 'Govee',
  goveelife: 'Govee (cloud)',
  nanoleaf: 'Nanoleaf',
  music_assistant: 'Music Assistant',
  cast: 'Google Cast',
  matter: 'Matter',
  hue: 'Philips Hue',
}

// "tplink" → "TP-Link Kasa"; a Toggle helper has no integration → "Helper".
export function integrationName(device: Device): string {
  if (device.primary.domain === 'input_boolean') return 'Helper'
  if (!device.integration) return ''
  return INTEGRATION_NAMES[device.integration] ?? device.integration.replace(/_/g, ' ')
}

export function stateLabel(state: string): string {
  return state.charAt(0).toUpperCase() + state.slice(1)
}

// [255, 120, 0] → "rgb(255 120 0)", for a light's color in CSS.
export function rgbCss(rgb: [number, number, number]): string {
  return `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`
}

// The player the now-playing bar controls: the one chosen on this device if it still
// exists, else whatever is playing, else the first.
export function pickPlayer(players: HomeEntity[], chosen: string | null): HomeEntity | null {
  return (
    players.find((p) => p.entityId === chosen) ?? players.find((p) => p.state === 'playing') ?? players[0] ?? null
  )
}

export type RoomKind = 'bedroom' | 'living' | 'office' | 'kitchen' | 'other'

// Which icon a room gets, from words in its Home Assistant name.
export function roomKind(name: string): RoomKind {
  const n = name.toLowerCase()
  if (/bed|nursery|guest/.test(n)) return 'bedroom'
  if (/living|lounge|family|den|tv/.test(n)) return 'living'
  if (/office|study|desk|work/.test(n)) return 'office'
  if (/kitchen|dining/.test(n)) return 'kitchen'
  return 'other'
}

// The colour a room's icon glows: the first light that's on and reports a colour.
// null when no coloured light is on.
export function roomGlow(room: Room): string | null {
  for (const device of room.devices) {
    const { state, light } = device.primary
    if (state === 'on' && light?.rgb) return rgbCss(light.rgb)
  }
  return null
}
