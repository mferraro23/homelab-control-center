import { type Auth } from '../auth'
import { PlayPauseButton } from '../components/EntityControls'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { musicPlayers, stateLabel } from '../home'
import { type Polled } from '../live'
import { type HomeEntity, type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; home: Polled<HomeSummary>; auth: Auth }

// Music Assistant's players: what's playing where, with play/pause once signed in.
// Comes from the same Home Assistant data as the Home page.
function MusicPage({ health, home, auth }: Props) {
  const players = musicPlayers(home.data?.entities ?? [])
  const canControl = auth.controlsEnabled && auth.signedIn
  const playing = players.filter((p) => p.state === 'playing').length
  // Two players with the same name (Music Assistant sometimes has two for one Nest
  // display): show the model so they can be told apart.
  const nameCounts = new Map<string, number>()
  for (const p of players) nameCounts.set(p.name, (nameCounts.get(p.name) ?? 0) + 1)

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Music</h1>
          <p className="subtitle">Music Assistant players, live from Home Assistant</p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Home Assistant" source={home} />
        </div>
      </header>

      {players.length > 0 && (
        <span className="chip count num">{playing === 0 ? 'Nothing playing' : `${playing} playing`}</span>
      )}

      <SourceMessage name="Home Assistant" source={home} />
      {home.data && players.length === 0 && (
        <p className="empty">No Music Assistant players. Add the Music Assistant integration in Home Assistant.</p>
      )}

      {home.updatedAt && players.length > 0 && (
        <div className="player-grid">
          {players.map((player) => (
            <PlayerCard
              key={player.entityId}
              player={player}
              showModel={(nameCounts.get(player.name) ?? 0) > 1}
              canControl={canControl}
              onSignedOut={auth.refresh}
            />
          ))}
        </div>
      )}
    </>
  )
}

function PlayerCard({
  player,
  showModel,
  canControl,
  onSignedOut,
}: {
  player: HomeEntity
  showModel: boolean
  canControl: boolean
  onSignedOut: () => void
}) {
  const active = player.state === 'playing' || player.state === 'paused'
  const where = [player.area, showModel ? player.model : null].filter(Boolean).join(' · ')

  return (
    <article className={`player ${player.state === 'playing' ? 'player-playing' : ''}`}>
      <div className="player-head">
        <div className="device-text">
          <span className="device-name">{player.name}</span>
          {where && <span className="device-meta">{where}</span>}
        </div>
        {canControl && active && <PlayPauseButton entity={player} label={player.name} onSignedOut={onSignedOut} />}
      </div>
      <div className="player-now">
        <i className={`dot ${player.state === 'playing' ? 'dot-ok' : ''}`} aria-hidden="true" />
        {player.detail ?? stateLabel(player.state)}
      </div>
    </article>
  )
}

export default MusicPage
