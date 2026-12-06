import { useEffect, useState } from 'react'
import { type Auth } from './auth'

// The leagues the Sports page can show. Keep in step with SportsConnector.Leagues
// in api/Connectors/SportsConnector.cs (the API rejects keys it doesn't know).
export const LEAGUES = [
  { key: 'nfl', label: 'NFL' },
  { key: 'nba', label: 'NBA' },
  { key: 'mlb', label: 'MLB' },
  { key: 'mls', label: 'MLS' },
  { key: 'epl', label: 'Premier League' },
  { key: 'laliga', label: 'La Liga' },
  { key: 'ucl', label: 'Champions League' },
] as const

export type LeagueKey = (typeof LEAGUES)[number]['key']

export const DEFAULT_LEAGUES: LeagueKey[] = ['nfl', 'nba']

export function isLeague(value: unknown): value is LeagueKey {
  return LEAGUES.some((l) => l.key === value)
}

export function leagueLabel(key: string): string {
  return LEAGUES.find((l) => l.key === key)?.label ?? key.toUpperCase()
}

// What GET /api/sports/games returns. Mirrors the records in SportsConnector.cs.
export type SportsTeam = {
  abbreviation: string // "PHX"
  location: string // "Phoenix"
  name: string // "Suns"
  displayName: string // "Phoenix Suns"
  logo: string | null
  score: string | null
}

export type SportsGame = {
  id: string
  league: string
  start: string // ISO 8601
  state: 'pre' | 'in'
  detail: string // "Q3 4:12" while live
  away: SportsTeam
  home: SportsTeam
  broadcasts: string[] // "Peacock", "NBC"
  espnUrl: string | null
}

export type SportsGames = { games: SportsGame[]; failedLeagues: string[] }

// GET /api/sports/teams: every team in the asked-for leagues.
export type SportsTeamInfo = {
  league: string
  abbreviation: string // ESPN's: "PHX"
  location: string
  name: string
  displayName: string
  logo: string | null
}

export type SportsTeams = { teams: SportsTeamInfo[]; failedLeagues: string[] }

// Your own codes for your streaming sites' links, where ESPN's (or ours) don't match:
// teams keyed by league and ESPN code, { "nba:NY": "nyk" }, used for {away}/{home};
// leagues keyed "league:<key>", { "league:epl": "pl" }, used for {league}.
export type TeamCodes = Record<string, string>

export function codeKey(league: string, abbreviation: string): string {
  return `${league}:${abbreviation.toUpperCase()}`
}

export function leagueCodeKey(league: string): string {
  return `league:${league}`
}

// A streaming site from Settings. A game's link is baseUrl + path, with the {tokens}
// in path filled in from the game, e.g. "https://example.tv/watch" + "{league}/{date}/{team1}-{team2}".
export type StreamSite = {
  id: string
  name: string
  baseUrl: string
  path: string
}

export function newSite(): StreamSite {
  return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: '', baseUrl: '', path: '{league}/{date}/{team1}-{team2}' }
}

// What each token becomes, for the Settings hint. Add ":3" to any token to keep the
// first 3 letters: {awayCity:3} -> "new" for New York.
export const LINK_TOKENS: { token: string; example: string }[] = [
  { token: '{date}', example: '2026-12-06 (the game’s day, your time zone)' },
  { token: '{team1} {team2}', example: 'the teams in the order shown: home first for soccer, away first for US sports' },
  { token: '{away} {home}', example: 'ny, phx (ESPN’s abbreviations, or your team codes below)' },
  { token: '{awayName} {homeName}', example: 'knicks, suns' },
  { token: '{awayCity} {homeCity}', example: 'new-york, phoenix' },
  { token: '{awayFull} {homeFull}', example: 'new-york-knicks, phoenix-suns' },
  { token: '{league}', example: 'nba, epl (or your league codes below)' },
]

// "New York Knicks" -> "new-york-knicks"; accents dropped, anything else becomes "-".
export function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// 2026-12-06 in this device's time zone: a 7:30 pm game is still "today" here,
// even though it's already tomorrow in UTC.
export function localDate(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Soccer lists the home team first ("Everton vs Fulham"); US sports list the
// away team first ("Knicks @ Suns").
export const SOCCER_LEAGUES: readonly string[] = ['mls', 'epl', 'laliga', 'ucl']

export function isSoccer(league: string): boolean {
  return SOCCER_LEAGUES.includes(league)
}

// The two teams in the order they're shown, and what goes between them.
export function matchup(game: SportsGame): { first: SportsTeam; second: SportsTeam; joiner: string } {
  return isSoccer(game.league)
    ? { first: game.home, second: game.away, joiner: 'vs' }
    : { first: game.away, second: game.home, joiner: '@' }
}

function tokenValues(game: SportsGame, codes: TeamCodes): Record<string, string> {
  const team = (prefix: string, t: SportsTeam) => ({
    [prefix]: slug(codes[codeKey(game.league, t.abbreviation)] ?? t.abbreviation),
    [`${prefix}Name`]: slug(t.name),
    [`${prefix}City`]: slug(t.location),
    [`${prefix}Full`]: slug(t.displayName),
  })
  const { first, second } = matchup(game)
  return {
    date: localDate(game.start),
    league: slug(codes[leagueCodeKey(game.league)] ?? game.league),
    ...team('away', game.away),
    ...team('home', game.home),
    // In the order shown: home first for soccer, away first otherwise.
    ...team('team1', first),
    ...team('team2', second),
  }
}

// The site's link for one game, or null if the base address isn't a web address
// (so a half-typed setting never turns into a broken or unsafe link).
// Unknown tokens are left as they are, so a typo shows up in the preview.
export function gameLink(site: StreamSite, game: SportsGame, codes: TeamCodes = {}): string | null {
  const base = site.baseUrl.trim()
  if (!/^https?:\/\/[^/\s]+/i.test(base)) return null
  const values = tokenValues(game, codes)
  const path = site.path.trim().replace(/\{(\w+)(?::(\d+))?\}/g, (whole, name: string, length?: string) => {
    const value = values[name]
    if (value === undefined) return whole
    return length ? value.replace(/-/g, '').slice(0, Number(length)) : value
  })
  if (!path) return base
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

// Whether ESPN lists this site as carrying the game: "Peacock" matches a broadcast
// called "Peacock" or "NBC/Peacock"; case and punctuation don't matter.
export function sitesCarrying(sites: StreamSite[], game: SportsGame): Set<string> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const broadcasts = game.broadcasts.map(norm).filter(Boolean)
  return new Set(
    sites
      .filter((site) => {
        const name = norm(site.name)
        return name.length > 0 && broadcasts.some((b) => b.includes(name) || name.includes(b))
      })
      .map((site) => site.id),
  )
}

// For the game lists on the Sports page and the board.
export function groupByDay(games: SportsGame[]): { day: string; games: SportsGame[] }[] {
  const days = new Map<string, SportsGame[]>()
  for (const game of games) {
    const day = localDate(game.start)
    days.set(day, [...(days.get(day) ?? []), game])
  }
  return [...days].map(([day, list]) => ({ day, games: list }))
}

// "Today", "Tomorrow", then "Tue, Dec 8".
export function dayLabel(day: string): string {
  const today = localDate(new Date().toISOString())
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (day === today) return 'Today'
  if (day === localDate(tomorrow.toISOString())) return 'Tomorrow'
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}

export function formatClock(iso: string, clock: '12h' | '24h'): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: clock === '12h' })
}

// A soccer one for the preview too: Everton (home) vs Fulham, today at 10:00.
export function sampleSoccerGame(): SportsGame {
  const start = new Date()
  start.setHours(10, 0, 0, 0)
  const team = (abbreviation: string, name: string): SportsTeam => ({
    abbreviation,
    location: name,
    name,
    displayName: name,
    logo: null,
    score: null,
  })
  return { ...sampleGame(), id: 'sample-soccer', league: 'epl', start: start.toISOString(), home: team('EVE', 'Everton'), away: team('FUL', 'Fulham') }
}

// A made-up game for the Settings preview: Knicks at Suns, tonight at 7:30.
export function sampleGame(): SportsGame {
  const start = new Date()
  start.setHours(19, 30, 0, 0)
  const team = (abbreviation: string, location: string, name: string): SportsTeam => ({
    abbreviation,
    location,
    name,
    displayName: `${location} ${name}`,
    logo: null,
    score: null,
  })
  return {
    id: 'sample',
    league: 'nba',
    start: start.toISOString(),
    state: 'pre',
    detail: '',
    away: team('NY', 'New York', 'Knicks'),
    home: team('PHX', 'Phoenix', 'Suns'),
    broadcasts: [],
    espnUrl: null,
  }
}

export type GamesState = {
  data: SportsGames | null
  error: string | null
  updatedAt: Date | null
  loading: boolean
}

const REFRESH_MS = 5 * 60_000

// The games for these leagues, asked for when the page opens, when the leagues
// change, and every 5 minutes after (the API caches ESPN for 5 minutes anyway).
export function useGames(leagues: string[]): GamesState {
  const key = [...leagues].sort().join(',')
  const [state, setState] = useState<GamesState>({ data: null, error: null, updatedAt: null, loading: true })

  useEffect(() => {
    let cancelled = false
    let controller: AbortController | null = null

    async function load() {
      controller?.abort()
      controller = new AbortController()
      setState((s) => ({ ...s, loading: true }))
      try {
        const response = await fetch(`/api/sports/games?leagues=${encodeURIComponent(key)}`, { signal: controller.signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = (await response.json()) as SportsGames
        if (!cancelled) setState({ data, error: null, updatedAt: new Date(), loading: false })
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return
        setState((s) => ({ ...s, error: err instanceof Error ? err.message : String(err), loading: false }))
      }
    }

    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
      controller?.abort()
    }
  }, [key])

  return state
}

export type TeamsState = { data: SportsTeams | null; error: string | null; loading: boolean }

// Every team in these leagues, for the Team codes page. Asked for once per league
// selection; the API keeps ESPN's lists for a day. "Loading" is derived (the last
// answer was for a different selection) rather than set at the start of the effect.
export function useTeams(leagues: string[]): TeamsState {
  const key = [...leagues].sort().join(',')
  const [state, setState] = useState<{ key: string | null; data: SportsTeams | null; error: string | null }>({
    key: null,
    data: null,
    error: null,
  })

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/sports/teams?leagues=${encodeURIComponent(key)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setState({ key, data: (await response.json()) as SportsTeams, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setState((s) => ({ ...s, key, error: err instanceof Error ? err.message : String(err) }))
      })
    return () => controller.abort()
  }, [key])

  return { data: state.data, error: state.error, loading: state.key !== key }
}

// Which TV "Play on TV" opens links on (Sports → Setup), and the sign-in it needs.
export type TvTarget = { entityId: string; app: string | null; auth: Auth }

export function tvTargetFrom(
  settings: { tvPlayer: string | null; tvBrowser: string },
  auth: Auth,
): TvTarget | undefined {
  return settings.tvPlayer ? { entityId: settings.tvPlayer, app: settings.tvBrowser.trim() || null, auth } : undefined
}
