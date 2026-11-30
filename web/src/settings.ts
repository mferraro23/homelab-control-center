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
}

export const DEFAULT_SETTINGS: Settings = {
  layout: 'admin',
  theme: 'dark',
  clock: '12h',
  keepAwake: false,
  hiddenMonitors: [],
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
