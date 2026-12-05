import { type Auth } from '../auth'
import RoomGrid from '../components/RoomGrid'
import Automations from '../components/Automations'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import { automationsFrom, roomsFrom } from '../home'
import { type Polled } from '../live'
import { type HomeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = { health: Polled<Health>; home: Polled<HomeSummary>; auth: Auth }

// An Automations button (HA scenes and scripts, in a popup) in the header, then
// Home Assistant's lights, plugs, fans and toggle helpers, one card per room (the
// rooms you set in HA), one row per device with its main switch. A device's other
// switches (a Kasa plug's status LED) are under Settings → Device extras.
// Speakers are on the Music page.
function HomePage({ health, home, auth }: Props) {
  const rooms = roomsFrom(home.data?.entities ?? [])
  const automations = automationsFrom(home.data?.entities ?? [])
  const canControl = auth.controlsEnabled && auth.signedIn

  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-title">
            <span className="page-tag tag-violet">Home Assistant</span>
            {/* "Home" next to "Home Assistant" read twice, so the title is for screen readers only. */}
            <h1 className="sr-only">Home</h1>
          </div>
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
          {home.updatedAt && (
            <Automations automations={automations} canControl={canControl} onSignedOut={auth.refresh} />
          )}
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

      {home.updatedAt && rooms.length > 0 && (
        <RoomGrid rooms={rooms} canControl={canControl} onSignedOut={auth.refresh} />
      )}
    </>
  )
}

export default HomePage
