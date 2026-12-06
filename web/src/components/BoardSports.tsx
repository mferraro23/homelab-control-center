import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { type Settings } from '../settings'
import {
  LEAGUES,
  type LeagueKey,
  type SportsGame,
  type StreamSite,
  dayLabel,
  formatClock,
  groupByDay,
  leagueLabel,
  localDate,
  matchup,
  tvTargetFrom,
  type TvTarget,
  useGames,
} from '../sports'
import { type Auth } from '../auth'
import { type HomeSummary } from '../types/Snapshot'
import { PlayOnTvButton, PlayOnTvSettings } from './PlayOnTv'
import { GameRow } from './SportsGames'
import StreamSites from './StreamSites'
import TeamCodes from './TeamCodes'

type Props = {
  settings: Settings
  update: (changes: Partial<Settings>) => void
  home: HomeSummary | null // its media players, for Play on TV
  auth: Auth
}

// The board's Sports tab: the Sports page's game list, a size up. On the wall tablet,
// Watch doesn't play the game on the tablet: it shows the link (big, with a copy
// button and a QR code) so it can be opened on a phone and cast to the TV from there.
function BoardSports({ settings, update, home, auth }: Props) {
  const tv = tvTargetFrom(settings, auth)
  const games = useGames(settings.sportsLeagues)
  const list = games.data?.games ?? []
  const [openId, setOpenId] = useState<string | null>(null)
  const [watching, setWatching] = useState<{ site: StreamSite; url: string; game: SportsGame } | null>(null)
  // The Sports page's Setup view (streaming sites, league and team codes), here
  // too: the board can't open other pages.
  const [setup, setSetup] = useState(false)
  const keyOf = (g: SportsGame) => `${g.league}-${g.id}`

  const toggleLeague = (key: LeagueKey) =>
    update({
      sportsLeagues: settings.sportsLeagues.includes(key)
        ? settings.sportsLeagues.filter((l) => l !== key)
        : [...settings.sportsLeagues, key],
    })

  return (
    <div className="board-sports">
      <div className="board-sports-bar">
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
        <button type="button" className="button-quiet board-sports-setup" aria-pressed={setup} onClick={() => setSetup((s) => !s)}>
          {setup ? '← Games' : 'Setup'}
        </button>
      </div>

      {setup ? (
        <div className="sports-setup">
          <StreamSites sites={settings.streamSites} codes={settings.teamCodes} update={update} />
          <PlayOnTvSettings home={home} settings={settings} update={update} />
          <TeamCodes leagues={settings.sportsLeagues} codes={settings.teamCodes} update={update} />
        </div>
      ) : (
      <>
      {games.error && <p className="text-warn">Couldn&apos;t load games ({games.error}).</p>}
      {(games.data?.failedLeagues.length ?? 0) > 0 && (
        <p className="text-warn">ESPN didn&apos;t answer for {games.data?.failedLeagues.join(', ')}.</p>
      )}
      {settings.sportsLeagues.length === 0 && <p className="empty">Pick a league above.</p>}
      {settings.sportsLeagues.length > 0 && games.data && list.length === 0 && (
        <p className="empty">No games in the next week for these leagues.</p>
      )}

      {groupByDay(list).map(({ day, games: dayGames }) => (
        <div key={day} className="game-day">
          <h2 className="eyebrow">{dayLabel(day)}</h2>
          <ul className="game-list">
            {dayGames.map((game) => (
              <GameRow
                key={keyOf(game)}
                game={game}
                clock={settings.clock}
                sites={settings.streamSites}
                codes={settings.teamCodes}
                tv={tv}
                open={openId === keyOf(game)}
                onToggle={() => setOpenId((c) => (c === keyOf(game) ? null : keyOf(game)))}
                onWatch={(site, url, g) => setWatching({ site, url, game: g })}
              />
            ))}
          </ul>
        </div>
      ))}

      </>
      )}

      {watching && <LinkSheet {...watching} clock={settings.clock} tv={tv} onClose={() => setWatching(null)} />}
    </div>
  )
}

// The game's link on one site, shown so it can be cast: readable, copyable, scannable.
function LinkSheet({
  site,
  url,
  game,
  clock,
  tv,
  onClose,
}: {
  site: StreamSite
  url: string
  game: SportsGame
  clock: Settings['clock']
  tv?: TvTarget
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function copy() {
    try {
      // Clipboard access needs HTTPS (dash.lan has it); on plain http this throws.
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const when = game.state === 'in' ? game.detail || 'Live' : `${dayLabel(localDate(game.start))}, ${formatClock(game.start, clock)}`

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="link-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="link-sheet-head">
          <div>
            <span className="eyebrow">
              {site.name || 'Stream'} · {leagueLabel(game.league)} · {when}
            </span>
            <h2 id="link-sheet-title">
              {matchup(game).first.displayName} <span className="team-at">{matchup(game).joiner}</span>{' '}
              {matchup(game).second.displayName}
            </h2>
          </div>
          <button type="button" className="button-quiet" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="link-sheet-body">
          <div className="link-sheet-url">
            <code className="link-url">{url}</code>
            <div className="link-actions">
              {tv && <PlayOnTvButton tv={tv} url={url} big />}
              <button type="button" className={tv ? 'button-quiet' : 'button'} onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy link'}
              </button>
              <a className="button-quiet" href={url} target="_blank" rel="noopener noreferrer">
                Open on this tablet
              </a>
            </div>
          </div>
          <figure className="link-qr">
            <QrImage text={url} />
            <figcaption>Scan with your phone, then cast to the Roku</figcaption>
          </figure>
        </div>
      </div>
    </div>
  )
}

function QrImage({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(text, { margin: 1, width: 360, color: { dark: '#101012', light: '#ffffff' } })
      .then((data) => {
        if (!cancelled) setSrc(data)
      })
      .catch(() => {
        if (!cancelled) setSrc(null)
      })
    return () => {
      cancelled = true
    }
  }, [text])
  return src ? <img className="qr" src={src} alt="QR code of the link" /> : <span className="qr" />
}

export default BoardSports
