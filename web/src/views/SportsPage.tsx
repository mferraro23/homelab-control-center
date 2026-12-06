import { useEffect, useState } from 'react'
import { SourceMessage } from '../components/SourceStatus'
import { shortAge } from '../format'
import { type Polled } from '../live'
import { type Settings } from '../settings'
import {
  LEAGUES,
  type LeagueKey,
  type SportsGame,
  type SportsTeam,
  type StreamSite,
  gameLink,
  leagueLabel,
  localDate,
  sitesCarrying,
  useGames,
} from '../sports'
import { type NewsSummary } from '../types/Snapshot'

type Props = {
  news: Polled<NewsSummary>
  settings: Settings
  update: (changes: Partial<Settings>) => void
}

// Sports headlines on the left; on the right, upcoming and live games from the
// leagues this device follows. Tapping a game opens its links on the streaming
// sites from Settings, and casting happens from there (the site's or app's own
// cast button).
function SportsPage({ news, settings, update }: Props) {
  const games = useGames(settings.sportsLeagues)
  const [openId, setOpenId] = useState<string | null>(null)
  const list = games.data?.games ?? []

  const toggleLeague = (key: LeagueKey) =>
    update({
      sportsLeagues: settings.sportsLeagues.includes(key)
        ? settings.sportsLeagues.filter((l) => l !== key)
        : [...settings.sportsLeagues, key],
    })

  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-title">
            <span className="page-tag tag-sage">ESPN</span>
            <h1>Sports</h1>
          </div>
          <p className="subtitle">Upcoming games from the leagues you follow. Tap one to watch it.</p>
        </div>
      </header>

      <div className="sports-layout">
        <SportsNews news={news} />

        <section className="sports-main" aria-label="Games">
          <div className="league-chips" role="group" aria-label="Leagues">
            {LEAGUES.map((league) => (
              <button
                key={league.key}
                type="button"
                className="league-chip"
                aria-pressed={settings.sportsLeagues.includes(league.key)}
                onClick={() => toggleLeague(league.key)}
              >
                {league.label}
              </button>
            ))}
          </div>

          {games.error && (
            <p className="text-warn" role="alert">
              Couldn&apos;t load games ({games.error}).{games.data ? ' Showing the last list.' : ''}
            </p>
          )}
          {(games.data?.failedLeagues.length ?? 0) > 0 && (
            <p className="text-warn">ESPN didn&apos;t answer for {games.data?.failedLeagues.join(', ')}. Try again in a few minutes.</p>
          )}
          {settings.sportsLeagues.length === 0 && <p className="empty">Pick a league above.</p>}
          {settings.sportsLeagues.length > 0 && games.loading && !games.data && <p className="empty">Loading games…</p>}
          {settings.sportsLeagues.length > 0 && games.data && list.length === 0 && (
            <p className="empty">No games in the next week for these leagues.</p>
          )}

          {groupByDay(list).map(({ day, games: dayGames }) => (
            <div key={day} className="game-day">
              <h2 className="eyebrow">{dayLabel(day)}</h2>
              <ul className="game-list">
                {dayGames.map((game) => (
                  <GameRow
                    key={`${game.league}-${game.id}`}
                    game={game}
                    clock={settings.clock}
                    sites={settings.streamSites}
                    open={openId === `${game.league}-${game.id}`}
                    onToggle={() =>
                      setOpenId((current) => (current === `${game.league}-${game.id}` ? null : `${game.league}-${game.id}`))
                    }
                  />
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </>
  )
}

function GameRow({
  game,
  clock,
  sites,
  open,
  onToggle,
}: {
  game: SportsGame
  clock: Settings['clock']
  sites: StreamSite[]
  open: boolean
  onToggle: () => void
}) {
  const live = game.state === 'in'
  const panelId = `watch-${game.league}-${game.id}`
  return (
    <li className={`game ${open ? 'is-open' : ''}`}>
      <button type="button" className="game-row" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <span className={`game-time num ${live ? 'is-live' : ''}`}>
          {live ? (
            <>
              <span className="live-dot" aria-hidden="true" />
              {game.detail || 'Live'}
            </>
          ) : (
            formatClock(game.start, clock)
          )}
        </span>
        <span className="game-teams">
          <TeamLine team={game.away} live={live} />
          <TeamLine team={game.home} live={live} home />
        </span>
        <span className="game-meta">
          <span className="page-tag tag-neutral">{leagueLabel(game.league)}</span>
          {game.broadcasts.length > 0 && <span className="game-tv">{game.broadcasts.join(' · ')}</span>}
        </span>
      </button>
      {open && <WatchPanel id={panelId} game={game} sites={sites} />}
    </li>
  )
}

function TeamLine({ team, live, home = false }: { team: SportsTeam; live: boolean; home?: boolean }) {
  return (
    <span className="team-line">
      {team.logo ? <img className="team-logo" src={team.logo} alt="" loading="lazy" /> : <span className="team-logo" />}
      <span className="team-name">
        {home && <span className="team-at">@ </span>}
        {team.displayName}
      </span>
      {live && team.score !== null && <span className="team-score num">{team.score}</span>}
    </span>
  )
}

// The streaming options for one game: every site from Settings, the ones ESPN says
// carry it first. Links open in a new tab; on a phone, a site with an app usually
// opens the app, which has the cast button.
function WatchPanel({ id, game, sites }: { id: string; game: SportsGame; sites: StreamSite[] }) {
  const carrying = sitesCarrying(sites, game)
  const ordered = [...sites].sort((a, b) => Number(carrying.has(b.id)) - Number(carrying.has(a.id)))

  return (
    <div id={id} className="watch-panel">
      {sites.length === 0 ? (
        <p className="hint">
          No streaming sites yet. <a href="#/settings">Add them in Settings → Sports</a>.
        </p>
      ) : (
        <ul className="watch-list">
          {ordered.map((site) => {
            const url = gameLink(site, game)
            return (
              <li key={site.id} className="watch-option">
                <span className="watch-name">
                  {site.name || 'Unnamed site'}
                  {carrying.has(site.id) && <span className="page-tag tag-mint">Airing here</span>}
                </span>
                {url ? (
                  <>
                    <code className="watch-url">{url}</code>
                    <a className="button watch-open" href={url} target="_blank" rel="noopener noreferrer">
                      Watch
                    </a>
                  </>
                ) : (
                  <span className="text-warn">Check this site&apos;s address in Settings.</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {game.espnUrl && (
        <a className="watch-espn" href={game.espnUrl} target="_blank" rel="noopener noreferrer">
          Game page on ESPN
        </a>
      )}
    </div>
  )
}

// Headlines from ESPN and CBS Sports (SportsNewsConnector), newest first.
function SportsNews({ news }: { news: Polled<NewsSummary> }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const items = news.data?.items ?? []

  return (
    <aside className="sports-news" aria-labelledby="sports-news-heading">
      <h2 id="sports-news-heading" className="eyebrow">
        Headlines
      </h2>
      <SourceMessage name="Sports news" source={news} />
      {news.data && items.length === 0 && <p className="hint">No new headlines.</p>}
      <ul>
        {items.map((item) => (
          <li key={item.url}>
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              <span className="sports-news-title">{item.title}</span>
              <span className="sports-news-meta">
                {item.source} · {shortAge(item.published, now)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </aside>
  )
}

function groupByDay(games: SportsGame[]): { day: string; games: SportsGame[] }[] {
  const days = new Map<string, SportsGame[]>()
  for (const game of games) {
    const day = localDate(game.start)
    days.set(day, [...(days.get(day) ?? []), game])
  }
  return [...days].map(([day, list]) => ({ day, games: list }))
}

// "Today", "Tomorrow", then "Tue, Dec 8".
function dayLabel(day: string): string {
  const today = localDate(new Date().toISOString())
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (day === today) return 'Today'
  if (day === localDate(tomorrow.toISOString())) return 'Tomorrow'
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}

function formatClock(iso: string, clock: Settings['clock']): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: clock === '12h' })
}

export default SportsPage
