// What the API pushes over the live connection (and GET /api/snapshot returns).
// Mirrors api/Sources/SnapshotStore.cs and the records in api/Connectors/*.cs.
// Keep them in sync by hand: TypeScript can't check what the API really sends.
import { type NodeSummary } from './NodeSummary'

export type SourceState<T> = {
  configured: boolean // false: no address/token set, so the API doesn't poll it
  data: T | null // last good answer, kept when a later poll fails
  error: string | null // why the most recent poll failed
  updatedAt: string | null // ISO 8601: when `data` was fetched
  checkedAt: string | null // ISO 8601: when the API last asked, success or not
}

export type PiHoleSummary = {
  blockingEnabled: boolean
  queriesTotal: number
  queriesBlocked: number
  percentBlocked: number // 0 to 100
  activeClients: number
  domainsOnBlocklist: number
  gravityUpdatedAt: string | null
}

export type UptimeMonitor = {
  id: number
  name: string
  group: string
  status: 'up' | 'down' | 'pending' | 'maintenance' | 'unknown'
  message: string | null
  pingMs: number | null
  checkedAt: string | null
  uptime24h: number | null // 0 to 1
}

export type UptimeSummary = { title: string; monitors: UptimeMonitor[] }

export type HomeEntity = {
  entityId: string // "light.kitchen"
  domain: string // "light"
  name: string
  state: string // "on", "off", "playing", "unavailable"...
  detail: string | null
  lastChanged: string | null
  // From HA's registries; all null if HA wouldn't say (then it goes under "Other").
  area: string | null // the room set in HA
  deviceId: string | null // entities of one device (a plug and its LED) share this
  deviceName: string | null
  integration: string | null // "tplink", "govee_light_local", "music_assistant"...
  model: string | null
  light: LightState | null // lights only
  media: MediaState | null // media players only
}

// What a media player is playing. Mirrors MediaState in the API.
export type MediaState = {
  title: string | null
  artist: string | null
  album: string | null
  artworkKey: string | null // load /api/home/entities/<id>/artwork?v=<key>
  volume: number | null // 0 to 100
  muted: boolean
  durationSeconds: number | null
  positionSeconds: number | null // as of positionUpdatedAt
  positionUpdatedAt: string | null
}

// What a light can do, and how it's set now. Mirrors LightState in the API.
export type LightState = {
  canDim: boolean
  canColor: boolean
  canWhite: boolean
  brightness: number | null // 1 to 100; null when off
  rgb: [number, number, number] | null
  colorTempKelvin: number | null // set when in white mode
  minKelvin: number
  maxKelvin: number
  effect: string | null
  effects: string[]
}

// One change to a light. Color, white and effect are alternatives.
export type LightCommand = {
  brightnessPct?: number
  rgb?: [number, number, number]
  colorTempKelvin?: number
  effect?: string
}

export type HomeSummary = { entities: HomeEntity[] }

export type Snapshot = {
  cluster?: SourceState<NodeSummary[]>
  pihole?: SourceState<PiHoleSummary>
  uptime?: SourceState<UptimeSummary>
  home?: SourceState<HomeSummary>
}
