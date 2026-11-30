import { useCallback, useEffect, useState } from 'react'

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
}

export type BoardTab = 'home' | 'music' | 'nodes' | 'pihole' | 'uptime'

export type NavPage = 'home' | 'music' | 'cluster' | 'uptime' | 'pihole'

export const NAV_LABELS: Record<NavPage, string> = {
  home: 'Home',
  music: 'Music',
  cluster: 'Cluster',
  uptime: 'Uptime',
  pihole: 'Pi-hole',
}

// Everyday pages first (the house), then the homelab ones.
export const DEFAULT_NAV_ORDER: NavPage[] = ['home', 'music', 'cluster', 'uptime', 'pihole']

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

  return {
    settings,
    // What's actually shown: the URL wins over the saved choice.
    effectiveLayout: urlLayout ?? settings.layout,
    layoutLockedByUrl: urlLayout !== null,
    update,
    reset,
  }
}

// The tab the board was left on. Pi-hole and Uptime used to share one "services"
// tab; a tablet saved on it opens on Pi-hole instead of jumping back to Home.
function boardTabFrom(saved: unknown): BoardTab {
  if (saved === 'services') return 'pihole'
  return (['home', 'music', 'nodes', 'pihole', 'uptime'] as unknown[]).includes(saved)
    ? (saved as BoardTab)
    : DEFAULT_SETTINGS.boardTab
}
