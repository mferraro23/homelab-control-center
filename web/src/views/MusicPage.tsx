import { type Auth } from '../auth'
import { MusicAssistantSettings, MusicAssistantStatus } from '../components/MusicAssistantControls'
import MusicAssistantFrame from '../components/MusicAssistantFrame'
import MusicSettings from '../components/MusicSettings'
import PageSettings from '../components/PageSettings'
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
          <div className="page-title">
            <span className="page-tag tag-violet">Now Playing</span>
            <h1>Music</h1>
          </div>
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

      <MusicAssistantFrame
        url={settings.musicAssistantUrl}
        status={home.data?.musicAssistant && <MusicAssistantStatus ma={home.data.musicAssistant} auth={auth} />}
      />

      <PageSettings title="Music settings">
        <MusicSettings url={settings.musicAssistantUrl} update={update} />
        <MusicAssistantSettings home={home} auth={auth} />
      </PageSettings>
    </>
  )
}

export default MusicPage
