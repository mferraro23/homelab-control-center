import { type Auth } from '../auth'
import RoomGrid from '../components/RoomGrid'
import SceneButtons from '../components/SceneButtons'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { roomsFrom, scenesFrom } from '../home'
import { type Polled } from '../live'
import { type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; home: Polled<HomeSummary>; auth: Auth }

// Scene buttons (HA scenes and scripts) across the top, then Home Assistant's
// lights, plugs, fans and toggle helpers, one card per room (the
// rooms you set in HA), one row per device with its main switch. A device's other
// switches (a Kasa plug's status LED) are under Settings → Device extras.
// Speakers are on the Music page.
function HomePage({ health, home, auth }: Props) {
  const rooms = roomsFrom(home.data?.entities ?? [])
  const scenes = scenesFrom(home.data?.entities ?? [])
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Home</h1>
          <p className="subtitle">
            Lights and plugs by room, live from Home Assistant.{' '}
            {auth.checked && !auth.controlsEnabled && 'Controls are turned off on the API.'}
            {auth.checked && auth.controlsEnabled && !auth.signedIn && (
              <>
                <a href="#/settings">Sign in under Settings</a> to use the switches.
              </>
            )}
          </p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Home Assistant" source={home} />
        </div>
      </header>

      <SourceMessage name="Home Assistant" source={home} />
      {home.data && rooms.length === 0 && (
        <p className="empty">
          Home Assistant has no lights, plugs, fans or toggle helpers yet. Add them in HA under Settings → Devices and
          services.
        </p>
      )}

      {home.updatedAt && <SceneButtons scenes={scenes} canControl={canControl} onSignedOut={auth.refresh} />}

      {home.updatedAt && rooms.length > 0 && (
        <RoomGrid rooms={rooms} canControl={canControl} onSignedOut={auth.refresh} />
      )}
    </>
  )
}

export default HomePage
