import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_LEAGUES, isLeague, type LeagueKey, type StreamSite, type TeamCodes } from './sports'

// Display settings, saved per device in the browser (localStorage), not on the API:
// the wall tablet wants the status board while the laptop wants the admin table.
export type Settings = {
  layout: 'admin' | 'board'
  theme: 'dark' | 'light' | 'system'
  clock: '12h' | '24h'
  keepAwake: boolean
  // Uptime Kuma monitor IDs not to show on this device. IDs, not names: a monitor
  // renamed in Kuma stays hidden. Kuma itself is untouched.
  hiddenMonitors: number[]
  // Music page: the player the now-playing bar controls (null: whichever is playing),
  // and where Music Assistant's own app is, shown below it.
  musicPlayer: string | null
  musicAssistantUrl: string
  // Which tab the status board shows; the wall tablet keeps its choice.
  boardTab: BoardTab
  // The sidebar's order on this device. The first one is the page "/" opens.
  navOrder: NavPage[]
  // The highlight colour (page tags, Pi-hole's query count and feed, buttons, the tab icon's dot),
  // as "#rrggbb". null: the built-in violet, which has its own light and dark shades.
  accentColor: string | null
  // Night mode (board only): between nightStart and nightEnd ("HH:MM", local time)
  // the board shows a dim clock on black instead of everything. Tap to peek.
  nightMode: boolean
  nightStart: string
  nightEnd: string
  // Sports page: the leagues it lists, and the streaming sites a game can be opened on.
  sportsLeagues: LeagueKey[]
  streamSites: StreamSite[]
  // Your codes for teams whose ESPN abbreviation is wrong for your sites' links.
  teamCodes: TeamCodes
  // Play on TV: the Home Assistant media player (an Android/Fire TV) that opens game
  // links, and its browser app ('' = Silk, the Fire TV's own).
  tvPlayer: string | null
  tvBrowser: string
}

export type BoardTab = 'home' | 'music' | 'sports' | 'nodes' | 'pihole' | 'uptime'

export type NavPage = 'home' | 'music' | 'sports' | 'cluster' | 'uptime' | 'pihole'

export const NAV_LABELS: Record<NavPage, string> = {
  home: 'Home',
  music: 'Music',
  sports: 'Sports',
  cluster: 'Cluster',
  uptime: 'Uptime',
  pihole: 'Pi-hole',
}

// Everyday pages first (the house), then the homelab ones.
export const DEFAULT_NAV_ORDER: NavPage[] = ['home', 'music', 'sports', 'cluster', 'uptime', 'pihole']

// Whatever was saved, cleaned up: unknown entries dropped, duplicates removed, and
// any page added in a later version appended, so an old saved order never hides it.
function navOrderFrom(value: unknown): NavPage[] {
  const known = Array.isArray(value)
    ? value.filter((p, i, all): p is NavPage => p in NAV_LABELS && all.indexOf(p) === i)
    : []
  return [...known, ...DEFAULT_NAV_ORDER.filter((p) => !known.includes(p))]
}

export const DEFAULT_SETTINGS: Settings = {
  layout: 'admin',
  theme: 'dark',
  clock: '12h',
  keepAwake: false,
  hiddenMonitors: [],
  musicPlayer: null,
  musicAssistantUrl: 'https://music.lan',
  boardTab: 'home',
  navOrder: DEFAULT_NAV_ORDER,
  accentColor: null,
  nightMode: false,
  nightStart: '22:00',
  nightEnd: '07:00',
  sportsLeagues: DEFAULT_LEAGUES,
  streamSites: [],
  teamCodes: {},
  tvPlayer: null,
  tvBrowser: '',
}

const STORAGE_KEY = 'homelab.settings.v1'

// Allowed values, used to validate whatever is in storage or the URL.
// Anything unrecognised falls back to the default instead of breaking the page.
const ALLOWED = {
  layout: ['admin', 'board'],
  theme: ['dark', 'light', 'system'],
  clock: ['12h', '24h'],
  keepAwake: [true, false],
} as const

function pick<K extends keyof typeof ALLOWED>(key: K, value: unknown): Settings[K] {
  return (ALLOWED[key] as readonly unknown[]).includes(value)
    ? (value as Settings[K])
    : DEFAULT_SETTINGS[key]
}

function load(): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> = {}
  // localStorage can throw (private windows, blocked storage), and what's in it
  // can be anything, so read defensively.
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {}
  } catch {
    saved = {}
  }
  return {
    layout: pick('layout', saved.layout),
    theme: pick('theme', saved.theme),
    clock: pick('clock', saved.clock),
    keepAwake: pick('keepAwake', saved.keepAwake),
    // A list, so it can't be checked against ALLOWED: keep only whole numbers.
    hiddenMonitors: Array.isArray(saved.hiddenMonitors)
      ? saved.hiddenMonitors.filter((id): id is number => Number.isInteger(id))
      : [],
    musicPlayer: typeof saved.musicPlayer === 'string' ? saved.musicPlayer : null,
    boardTab: boardTabFrom(saved.boardTab),
    navOrder: navOrderFrom(saved.navOrder),
    accentColor: hexColorFrom(saved.accentColor),
    nightMode: saved.nightMode === true,
    nightStart: timeFrom(saved.nightStart) ?? DEFAULT_SETTINGS.nightStart,
    nightEnd: timeFrom(saved.nightEnd) ?? DEFAULT_SETTINGS.nightEnd,
    sportsLeagues: Array.isArray(saved.sportsLeagues)
      ? saved.sportsLeagues.filter((l, i, all): l is LeagueKey => isLeague(l) && all.indexOf(l) === i)
      : DEFAULT_SETTINGS.sportsLeagues,
    streamSites: streamSitesFrom(saved.streamSites),
    teamCodes: teamCodesFrom(saved.teamCodes),
    tvPlayer: typeof saved.tvPlayer === 'string' && /^media_player\.[a-z0-9_]+$/.test(saved.tvPlayer) ? saved.tvPlayer : null,
    tvBrowser: typeof saved.tvBrowser === 'string' ? saved.tvBrowser : '',
    // Only http(s) addresses: anything else in an <iframe src> could run script.
    musicAssistantUrl:
      typeof saved.musicAssistantUrl === 'string' && /^https?:\/\//.test(saved.musicAssistantUrl)
        ? saved.musicAssistantUrl
        : DEFAULT_SETTINGS.musicAssistantUrl,
  }
}

// `?layout=board` in the address overrides the saved layout. Bookmark it on the
// wall tablet: kiosk browsers sometimes clear storage, and the URL survives that.
function layoutFromUrl(): Settings['layout'] | null {
  const value = new URLSearchParams(window.location.search).get('layout')
  return value === 'admin' || value === 'board' ? value : null
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load)
  const urlLayout = layoutFromUrl()

  const update = useCallback((changes: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...changes }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Not saved, but still applied for this visit.
      }
      return next
    })
  }, [])

  const reset = useCallback(() => update(DEFAULT_SETTINGS), [update])

  // Apply the theme to <html data-theme="...">, where the CSS picks it up.
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  // Apply the accent colour (see applyAccent).
  useEffect(() => applyAccent(settings.accentColor), [settings.accentColor])

  return {
    settings,
    // What's actually shown: the URL wins over the saved choice.
    effectiveLayout: urlLayout ?? settings.layout,
    layoutLockedByUrl: urlLayout !== null,
    update,
    reset,
  }
}

// The tab the board was left on; anything unknown opens Home.
function boardTabFrom(saved: unknown): BoardTab {
  return (['home', 'music', 'sports', 'nodes', 'pihole', 'uptime'] as unknown[]).includes(saved)
    ? (saved as BoardTab)
    : DEFAULT_SETTINGS.boardTab
}

// Sites with the right fields. Addresses are kept as typed, even half-finished ones,
// so nothing is lost on reload; gameLink() only ever links to http(s) addresses.
function streamSitesFrom(value: unknown): StreamSite[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (s): s is StreamSite =>
        typeof s === 'object' &&
        s !== null &&
        ['id', 'name', 'baseUrl', 'path'].every((k) => typeof (s as Record<string, unknown>)[k] === 'string'),
    )
    .map((site) => ({ ...site, path: inShownOrder(site.path) }))
}

// Paths saved before {team1}/{team2} existed put {away} before {home}. That's the
// order shown for US sports, but soccer is shown (and linked) home first, so
// {away}…{home} becomes {team1}…{team2}: the same for US sports, home first for
// soccer. Paths that put {home} first, or use only one of them, stay as they are.
function inShownOrder(path: string): string {
  const away = path.search(/\{away(Name|City|Full)?(:\d+)?\}/)
  const home = path.search(/\{home(Name|City|Full)?(:\d+)?\}/)
  if (away === -1 || home === -1 || away > home) return path
  return path.replace(/\{away(Name|City|Full)?(:\d+)?\}/g, '{team1$1$2}').replace(/\{home(Name|City|Full)?(:\d+)?\}/g, '{team2$1$2}')
}

// { "nba:NY": "nyk" }: string values only, blanks dropped.
function teamCodesFrom(value: unknown): TeamCodes {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''),
  )
}

// "07:00" and "22:30" pass; anything else (including "7:00") is null.
export function timeFrom(value: unknown): string | null {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null
}

// "#A78BFA" -> "#a78bfa"; anything that isn't a 6-digit hex colour -> null (the default).
export function hexColorFrom(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null
}

// The default accent: what the tab icon's dot uses when nothing is chosen.
export const DEFAULT_ACCENT = '#a78bfa'

// Sets the accent on <html> as inline CSS variables, which beat the theme's own
// values in App.css. null removes them, so the theme's tuned violet comes back.
// --pihole-on is the text colour for buttons filled with the accent: dark on a
// light colour (amber, mint), white on a dark one, so the label stays readable.
function applyAccent(color: string | null) {
  const style = document.documentElement.style
  if (color) {
    style.setProperty('--pihole', color)
    style.setProperty('--pihole-soft', `color-mix(in srgb, ${color} 15%, transparent)`)
    style.setProperty('--pihole-on', luminance(color) > 0.45 ? '#1c1c1c' : '#ffffff')
    // For text on the light theme: the accent darkened until it reads on white.
    // The lighter the colour, the more black it needs.
    style.setProperty('--pihole-ink', `color-mix(in srgb, ${color} ${Math.round(100 - luminance(color) * 55)}%, #000)`)
  } else {
    style.removeProperty('--pihole')
    style.removeProperty('--pihole-soft')
    style.removeProperty('--pihole-on')
    style.removeProperty('--pihole-ink')
  }
  setFavicon(color ?? DEFAULT_ACCENT)
}

// 0 (black) to 1 (white), as the eye sees it: green counts most, blue least.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// The tab icon (public/favicon.svg) drawn again with its dot in the chosen accent.
// favicon.svg itself stays as what shows before the app has loaded.
function setFavicon(color: string) {
  const svg = FAVICON.replace(DEFAULT_ACCENT, color)
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (link) link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`
}

// Keep in step with public/favicon.svg: the sidebar's mark (a rounded square with
// a plus) on a dark tile, with an accent dot in the corner.
const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
  '<rect width="32" height="32" rx="8" fill="#101012"/>' +
  '<g fill="none" stroke="#f4f4f5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '<rect x="7" y="7" width="18" height="18" rx="4"/><path d="M16 11.5v9M11.5 16h9"/></g>' +
  `<circle cx="25" cy="25" r="4" fill="${DEFAULT_ACCENT}" stroke="#101012" stroke-width="2"/></svg>`
