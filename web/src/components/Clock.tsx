import { useEffect, useState } from 'react'

// A live clock for the status board. Its own state, so ticking re-renders only
// this component, not the whole page.
function Clock({ format }: { format: '12h' | '24h' }) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    // Tick every second; cheap, and the minute flips on time.
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const parts = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: format === '12h',
  }).formatToParts(now)
  const time = parts
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim()
  const period = parts.find((part) => part.type === 'dayPeriod')?.value
  const date = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="clock">
      <time className="clock-time" dateTime={now.toISOString()}>
        {time}
        {period && <span className="clock-period">{period}</span>}
      </time>
      <div className="clock-date">{date}</div>
    </div>
  )
}

export default Clock
