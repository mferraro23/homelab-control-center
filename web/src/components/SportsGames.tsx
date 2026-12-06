import { type Settings } from '../settings'
import { PlayOnTvButton } from './PlayOnTv'
import {
  type SportsGame,
  type SportsTeam,
  type StreamSite,
  type TeamCodes,
  type TvTarget,
  gameLink,
  leagueLabel,
  formatClock,
  matchup,
  sitesCarrying,
} from '../sports'

// The pieces of a game list, shared by the Sports page and the board's Sports tab.

export function GameRow({
  game,
  clock,
  sites,
  open,
  onToggle,
  onWatch,
  codes,
  tv,
}: {
  game: SportsGame
  clock: Settings['clock']
  sites: StreamSite[]
  codes: TeamCodes
  tv?: TvTarget // Play on TV, when a TV is set in Sports → Setup
  open: boolean
  onToggle: () => void
  onWatch?: OnWatch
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
          <TeamLine team={matchup(game).first} live={live} />
          <TeamLine team={matchup(game).second} live={live} joiner={matchup(game).joiner} />
        </span>
        <span className="game-meta">
          <span className="page-tag tag-neutral">{leagueLabel(game.league)}</span>
          {game.broadcasts.length > 0 && <span className="game-tv">{game.broadcasts.join(' · ')}</span>}
        </span>
      </button>
      {open && <WatchPanel id={panelId} game={game} sites={sites} codes={codes} onWatch={onWatch} tv={tv} />}
    </li>
  )
}

// joiner: shown before the second team, "@" (US sports) or "vs" (soccer).
export function TeamLine({ team, live, joiner }: { team: SportsTeam; live: boolean; joiner?: string }) {
  return (
    <span className="team-line">
      {team.logo ? <img className="team-logo" src={team.logo} alt="" loading="lazy" /> : <span className="team-logo" />}
      <span className="team-name">
        {joiner && <span className="team-at">{joiner} </span>}
        {team.displayName}
      </span>
      {live && team.score !== null && <span className="team-score num">{team.score}</span>}
    </span>
  )
}

// What Watch does instead of opening the link, when given (the wall board shows the
// link so a phone can pick it up, rather than playing it on the tablet).
export type OnWatch = (site: StreamSite, url: string, game: SportsGame) => void

// The streaming options for one game: every site from Settings, the ones ESPN says
// carry it first. Links open in a new tab; on a phone, a site with an app usually
// opens the app, which has the cast button.
export function WatchPanel({
  id,
  game,
  sites,
  codes,
  onWatch,
  tv,
}: {
  id: string
  game: SportsGame
  sites: StreamSite[]
  codes: TeamCodes
  tv?: TvTarget
  onWatch?: OnWatch
}) {
  const carrying = sitesCarrying(sites, game)
  const ordered = [...sites].sort((a, b) => Number(carrying.has(b.id)) - Number(carrying.has(a.id)))

  return (
    <div id={id} className="watch-panel">
      {sites.length === 0 ? (
        <p className="hint">
          No streaming sites yet. <a href="#/sports/setup">Add them in Sports → Setup</a>.
        </p>
      ) : (
        <ul className="watch-list">
          {ordered.map((site) => {
            const url = gameLink(site, game, codes)
            return (
              <li key={site.id} className="watch-option">
                <span className="watch-name">
                  {site.name || 'Unnamed site'}
                  {carrying.has(site.id) && <span className="page-tag tag-mint">Airing here</span>}
                </span>
                {url ? (
                  <>
                    <code className="watch-url">{url}</code>
                    <span className="watch-actions">
                      {tv && <PlayOnTvButton tv={tv} url={url} />}
                      {onWatch ? (
                        <button type="button" className="button watch-open" onClick={() => onWatch(site, url, game)}>
                          Watch
                        </button>
                      ) : (
                        <a className="button watch-open" href={url} target="_blank" rel="noopener noreferrer">
                          Watch
                        </a>
                      )}
                    </span>
                  </>
                ) : (
                  <span className="text-warn">Check this site&apos;s address in Sports → Setup.</span>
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
