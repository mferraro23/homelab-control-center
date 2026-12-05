import { type WeatherSummary } from '../types/Snapshot'

// Home Assistant's condition names, in words.
const LABELS: Record<string, string> = {
  'clear-night': 'Clear',
  cloudy: 'Cloudy',
  exceptional: 'Unusual weather',
  fog: 'Fog',
  hail: 'Hail',
  lightning: 'Thunderstorms',
  'lightning-rainy': 'Thunderstorms',
  partlycloudy: 'Partly cloudy',
  pouring: 'Heavy rain',
  rainy: 'Rain',
  snowy: 'Snow',
  'snowy-rainy': 'Sleet',
  sunny: 'Sunny',
  windy: 'Windy',
  'windy-variant': 'Windy',
}

const degrees = (value: number | null) => (value === null ? '–' : `${Math.round(value)}°`)

// The board's weather line, under the clock: an icon, the temperature now, and
// today's high and low. From Home Assistant's weather entity (WeatherConnector).
function BoardWeather({ weather }: { weather: WeatherSummary }) {
  const today = weather.days[0]
  const label = LABELS[weather.condition] ?? weather.condition
  // One short line: today's high and low (plus rain when it's likely), or "feels
  // like" when there's no forecast. Long enough to read, short enough not to cut off.
  const parts: string[] = []
  if (today && (today.high !== null || today.low !== null)) {
    parts.push(`H ${degrees(today.high)} · L ${degrees(today.low)}`)
    if (today.precipitationChance !== null && today.precipitationChance >= 20) {
      parts.push(`${today.precipitationChance}% rain`)
    }
  } else if (weather.apparentTemperature !== null) {
    parts.push(`Feels ${degrees(weather.apparentTemperature)}`)
  }
  return (
    <div className="board-weather" aria-label={`Weather: ${label}, ${degrees(weather.temperature)}`}>
      <WeatherIcon condition={weather.condition} />
      <span className="board-weather-temp mono">{degrees(weather.temperature)}</span>
      <span className="board-weather-text">
        <span className="board-weather-label">{label}</span>
        {parts.length > 0 && <span className="board-weather-detail">{parts.join(' · ')}</span>}
      </span>
    </div>
  )
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

// Line icons on the same 24px grid as the sidebar's.
const CLOUD = 'M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 11 3.5 3.5 0 0 0 7 18z'
const SMALL_CLOUD = 'M8 20h9a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8.1 14 3 3 0 0 0 8 20z'
const SUN_RAYS = 'M12 2v2M4.9 4.9l1.4 1.4M2 12h2M19.1 4.9l-1.4 1.4M22 12h-2'

function WeatherIcon({ condition }: { condition: string }) {
  let body: React.ReactNode
  switch (condition) {
    case 'sunny':
      body = (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      )
      break
    case 'clear-night':
      body = <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
      break
    case 'partlycloudy':
      body = (
        <>
          <path d="M8.5 9.2A4 4 0 0 1 15.8 9" />
          <path d={SUN_RAYS} />
          <path d={SMALL_CLOUD} />
        </>
      )
      break
    case 'rainy':
    case 'pouring':
      body = (
        <>
          <path d="M7 15h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 8 3.5 3.5 0 0 0 7 15z" />
          <path d={condition === 'pouring' ? 'M8 18l-1 3M12 18l-1 3M16 18l-1 3' : 'M9 18l-1 2.5M15 18l-1 2.5'} />
        </>
      )
      break
    case 'lightning':
    case 'lightning-rainy':
      body = (
        <>
          <path d="M7 15h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 8 3.5 3.5 0 0 0 7 15z" />
          <path d="M12.5 14l-2 4h3l-2 4" />
        </>
      )
      break
    case 'snowy':
    case 'snowy-rainy':
    case 'hail':
      body = (
        <>
          <path d="M7 15h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 8 3.5 3.5 0 0 0 7 15z" />
          <path d="M8 18.5h.01M12 20h.01M16 18.5h.01M10 21.5h.01M14 21.5h.01" strokeWidth={2.4} />
        </>
      )
      break
    case 'fog':
      body = <path d="M4 9h16M6 13h12M4 17h16" />
      break
    case 'windy':
    case 'windy-variant':
      body = <path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h8" />
      break
    default: // cloudy, exceptional, anything new
      body = <path d={CLOUD} />
  }
  return (
    <svg className="board-weather-icon" viewBox="0 0 24 24" {...STROKE} aria-hidden="true">
      {body}
    </svg>
  )
}

export default BoardWeather
