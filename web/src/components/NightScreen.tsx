import { useEffect, useState } from 'react'
import { type WeatherSummary } from '../types/Snapshot'
import BoardWeather from './BoardWeather'
import Clock from './Clock'

type Props = {
  clock: '12h' | '24h'
  weather: WeatherSummary | null
  attention: number // things in "Needs attention": still shown at night, quietly
  onWake: () => void
}

// The board at night: a dim clock, the weather and nothing else, on black. Black
// pixels give off no light on an OLED screen and very little on an LCD, so the
// tablet barely lights the room. (A web page can't dim the backlight itself.)
//
// The block drifts a few pixels every minute, so the same pixels aren't lit all
// night (burn-in on OLED, image retention on LCD).
function NightScreen({ clock, weather, attention, onWake }: Props) {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const timer = setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 15_000)
    return () => clearInterval(timer)
  }, [])
  // A slow loop through 16 positions within ±12 px.
  const step = minute % 16
  const dx = Math.round(Math.sin((step / 16) * Math.PI * 2) * 12)
  const dy = Math.round(Math.cos((step / 16) * Math.PI * 2) * 12)

  return (
    <button type="button" className="night" onClick={onWake} aria-label="Night mode. Tap to show the board.">
      <span className="night-block" style={{ transform: `translate(${dx}px, ${dy}px)` }}>
        <Clock format={clock} />
        {weather && <BoardWeather weather={weather} />}
        {attention > 0 && (
          <span className="night-attention">
            <i className="dot dot-warn" aria-hidden="true" />
            {attention === 1 ? '1 thing needs attention' : `${attention} things need attention`}
          </span>
        )}
      </span>
      <span className="night-hint">Tap to show the board</span>
    </button>
  )
}

export default NightScreen
