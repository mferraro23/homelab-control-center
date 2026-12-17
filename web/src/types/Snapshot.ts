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
  blockingTimerSeconds: number | null // seconds left on a pause, as of the snapshot
  history: PiHoleBucket[] // last 24 h in 10-minute buckets, oldest first
  recentBlocked: PiHoleBlockedQuery[] // newest first, one per domain
  topBlocked: PiHoleCount[]
  topClients: PiHoleCount[]
  allowed: PiHoleListedDomain[] // Pi-hole's own exact allow list
  denied: PiHoleListedDomain[] // ...and deny list
  gravityRun: PiHoleGravityRun | null // the last "update blocklists" started here
}

export type PiHoleBucket = { time: string; total: number; blocked: number }
export type PiHoleBlockedQuery = { domain: string; client: string; time: string }
export type PiHoleCount = { name: string; count: number }
export type PiHoleListedDomain = { domain: string; comment: string | null; addedAt: string | null }
export type PiHoleGravityRun = {
  running: boolean
  startedAt: string
  finishedAt: string | null
  succeeded: boolean | null
  message: string | null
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
  recent: UptimeBeat[] // last ~30 heartbeats, oldest first
}

export type UptimeBeat = { status: UptimeMonitor['status']; pingMs: number | null }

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

export type HomeSummary = { entities: HomeEntity[]; sun?: SunInfo | null; musicAssistant?: MusicAssistantInfo | null }

// The Music Assistant add-on, from its update entity in HA. Mirrors MusicAssistantInfo in the API.
export type MusicAssistantInfo = {
  addonSlug: string
  version: string | null
  latestVersion: string | null
  updating: boolean
  autoUpdate: boolean
  players: number // Music Assistant's media players in HA
  playersAvailable: number // of those, how many HA can reach right now
}

// "Lights follow the sun": HA's sun.sun and the automation.sun_* automations.
export type SunInfo = {
  aboveHorizon: boolean
  nextSetting: string | null
  nextRising: string | null
  automations: SunAutomation[]
}
export type SunAutomation = { entityId: string; name: string; enabled: boolean; lastTriggered: string | null }

// api/Connectors/WeatherConnector.cs: from Home Assistant's weather entity.
export type WeatherSummary = {
  entityId: string
  condition: string // HA's: "sunny", "partlycloudy", "rainy", "clear-night"...
  temperature: number | null
  temperatureUnit: string | null // "°F" or "°C"
  apparentTemperature: number | null // feels like
  humidity: number | null
  windSpeed: number | null
  windSpeedUnit: string | null
  days: WeatherDay[] // today first; empty if HA gave no forecast
}

export type WeatherDay = {
  date: string
  condition: string | null
  high: number | null
  low: number | null
  precipitationChance: number | null
}

// api/Connectors/NewsConnector.cs: tech and AI headlines from RSS feeds.
export type NewsSummary = { items: NewsItem[]; failedFeeds: string[] }
export type NewsItem = { title: string; url: string; source: string; published: string }

export type Snapshot = {
  cluster?: SourceState<NodeSummary[]>
  pihole?: SourceState<PiHoleSummary>
  uptime?: SourceState<UptimeSummary>
  home?: SourceState<HomeSummary>
  weather?: SourceState<WeatherSummary>
  news?: SourceState<NewsSummary>
  sportsNews?: SourceState<NewsSummary> // api/Connectors/SportsNewsConnector.cs: same shape, sports feeds
}
