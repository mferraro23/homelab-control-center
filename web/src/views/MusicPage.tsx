import { type Auth } from '../auth'
import NowPlaying from '../components/NowPlaying'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { musicPlayers, pickPlayer } from '../home'
import { type Polled } from '../live'
import { type Settings } from '../settings'
import { type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  home: Polled<HomeSummary>
  auth: Auth
  settings: Settings
  update: (changes: Partial<Settings>) => void
}

// Two parts:
// 1. A now-playing bar for everyday use: artwork, play/pause/next, volume, and
//    which speaker it controls. Talks to Music Assistant's players through Home
//    Assistant and our API, behind the same sign-in as the light switches.
// 2. Music Assistant's own app underneath, for browsing the library, search,
//    queues and playlists. Served at https://music.lan (cluster/music-assistant/).
function MusicPage({ health, home, auth, settings, update }: Props) {
  const players = musicPlayers(home.data?.entities ?? [])
  const player = pickPlayer(players, settings.musicPlayer)
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Music</h1>
          <p className="subtitle">Music Assistant, live from Home Assistant</p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Home Assistant" source={home} />
        </div>
      </header>

      <SourceMessage name="Home Assistant" source={home} />

      {player && (
        <NowPlaying
          player={player}
          players={players}
          onSelect={(entityId) => update({ musicPlayer: entityId })}
          canControl={canControl}
          showSignInHint={auth.checked && auth.controlsEnabled && !auth.signedIn}
          onSignedOut={auth.refresh}
        />
      )}

      <MusicAssistantFrame url={settings.musicAssistantUrl} />
    </>
  )
}

// Music Assistant's own web app, for everything the bar above doesn't do.
function MusicAssistantFrame({ url }: { url: string }) {
  return (
    <section className="ma-frame-wrap" aria-label="Music Assistant">
      <div className="ma-frame-head">
        <h2 className="eyebrow">Music Assistant</h2>
        <a href={url} target="_blank" rel="noreferrer">
          Open in a new tab ↗
        </a>
      </div>
      <iframe className="ma-frame" src={url} title="Music Assistant" allow="autoplay; fullscreen" />
      <p className="hint">
        Blank? This device needs <code>music.lan</code> in Pi-hole and the home certificate trusted, like dash.lan. The
        address can be changed under Settings → Music.
      </p>
    </section>
  )
}

export default MusicPage
