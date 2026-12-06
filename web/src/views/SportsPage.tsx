import { useEffect, useState } from 'react'
import { SourceMessage } from '../components/SourceStatus'
import { shortAge } from '../format'
import { type Polled } from '../live'
import { type Settings } from '../settings'
import { GameRow } from '../components/SportsGames'
import { PlayOnTvSettings } from '../components/PlayOnTv'
import StreamSites from '../components/StreamSites'
import { type Auth } from '../auth'
import { type HomeSummary } from '../types/Snapshot'
import TeamCodes from '../components/TeamCodes'
import { LEAGUES, type LeagueKey, dayLabel, groupByDay, tvTargetFrom, useGames } from '../sports'
import { type NewsSummary } from '../types/Snapshot'

type Props = {
  news: Polled<NewsSummary>
  home: Polled<HomeSummary> // its media players, for Play on TV
  auth: Auth
  settings: Settings
  update: (changes: Partial<Settings>) => void
}

// Sports headlines on the left; on the right, upcoming and live games from the
// leagues this device follows. Tapping a game opens its links on the streaming
// sites from Settings, and casting happens from there (the site's or app's own
// cast button).
function SportsPage({ news, home, auth, settings, update }: Props) {
  const tv = tvTargetFrom(settings, auth)
  // #/sports/setup shows the Setup view (streaming sites, league and team codes) in
  // place of the games: same page, so the headlines stay, and Back returns to the
  // games. #/sports/teams is the old address for it.
  const showSetup = window.location.hash === '#/sports/setup' || window.location.hash === '#/sports/teams'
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
          <p className="subtitle">
            {showSetup
              ? 'Streaming sites, and the league and team codes in their links.'
              : 'Upcoming games from the leagues you follow. Tap one to watch it.'}
          </p>
        </div>
        <div className="page-meta">
          <a className="button-quiet sports-view-link" href={showSetup ? '#/sports' : '#/sports/setup'}>
            {showSetup ? '← Games' : 'Setup'}
          </a>
        </div>
      </header>

      <div className="sports-layout">
        <SportsNews news={news} />

        {showSetup ? (
          <div className="sports-setup">
            <StreamSites sites={settings.streamSites} codes={settings.teamCodes} update={update} />
            <PlayOnTvSettings home={home.data} settings={settings} update={update} />
            <TeamCodes leagues={settings.sportsLeagues} codes={settings.teamCodes} update={update} />
          </div>
        ) : (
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
                codes={settings.teamCodes}
                tv={tv}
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
        )}
      </div>
    </>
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

export default SportsPage
