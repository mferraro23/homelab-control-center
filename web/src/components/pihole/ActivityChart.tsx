import { useEffect, useState } from 'react'
import { formatCount } from '../../format'
import { type PiHoleBucket } from '../../types/Snapshot'

// The last 24 hours of DNS traffic, one bar per 10 minutes: the grey part is all
// queries, the violet part the ones Pi-hole blocked. Bars grow in on first show and
// glide to new heights as each new minute of data arrives.
function ActivityChart({ history, compact = false }: { history: PiHoleBucket[]; compact?: boolean }) {
  const [grown, setGrown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  if (history.length === 0) return null

  const peak = Math.max(1, ...history.map((b) => b.total))
  const totals = history.reduce((sum, b) => sum + b.total, 0)
  const blocked = history.reduce((sum, b) => sum + b.blocked, 0)
  const busiest = history.reduce((a, b) => (b.total > a.total ? b : a))
  const width = history.length * 6
  const height = compact ? 70 : 110

  return (
    <figure className={`activity ${compact ? 'activity-compact' : ''}`}>
      <figcaption className="activity-head">
        <span className="eyebrow">Last 24 hours</span>
        <span className="activity-legend">
          <span>
            <i className="swatch swatch-total" aria-hidden="true" /> queries
          </span>
          <span>
            <i className="swatch swatch-blocked" aria-hidden="true" /> blocked
          </span>
          <span className="text-faint">
            busiest {time(busiest.time)} · {formatCount(busiest.total)}
          </span>
        </span>
      </figcaption>
      <svg
        className="activity-chart"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${formatCount(totals)} queries in the last 24 hours, ${formatCount(blocked)} blocked`}
      >
        {history.map((b, i) => {
          const total = (b.total / peak) * height
          const block = (b.blocked / peak) * height
          const last = i === history.length - 1
          return (
            <g
              key={b.time}
              className={`activity-bar ${last ? 'is-latest' : ''}`}
              style={{ transform: `scaleY(${grown ? 1 : 0})`, transitionDelay: grown ? `${Math.min(i * 4, 500)}ms` : '0ms' }}
            >
              <title>
                {time(b.time)}: {formatCount(b.total)} queries, {formatCount(b.blocked)} blocked
              </title>
              <rect className="bar-total" x={i * 6 + 0.5} y={height - total} width={5} height={total} rx={1} />
              <rect className="bar-blocked" x={i * 6 + 0.5} y={height - block} width={5} height={block} rx={1} />
            </g>
          )
        })}
      </svg>
      <div className="activity-axis" aria-hidden="true">
        <span>{time(history[0].time)}</span>
        <span>{time(history[Math.floor(history.length / 2)].time)}</span>
        <span>now</span>
      </div>
    </figure>
  )
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export default ActivityChart
