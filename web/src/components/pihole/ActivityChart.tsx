import { formatCount } from '../../format'
import { type PiHoleBucket } from '../../types/Snapshot'

const WIDTH = 560

// The last 24 hours of DNS traffic in 10-minute steps: a line for all queries, a
// filled area underneath for the ones Pi-hole blocked, and a dot on the busiest
// moment. Two paths instead of a bar per bucket, so it stays cheap to redraw on
// every live update. The chart wipes in from the left once when it first appears.
function ActivityChart({ history, compact = false }: { history: PiHoleBucket[]; compact?: boolean }) {
  if (history.length < 2) return null

  const height = compact ? 90 : 118
  const peak = Math.max(1, ...history.map((b) => b.total))
  const step = WIDTH / (history.length - 1)
  const y = (n: number) => (height - 4 - (n / peak) * (height - 12)).toFixed(1)
  const x = (i: number) => (i * step).toFixed(1)
  const totalLine = history.map((b, i) => `${i ? 'L' : 'M'}${x(i)},${y(b.total)}`).join('')
  const blockedLine = history.map((b, i) => `${i ? 'L' : 'M'}${x(i)},${y(b.blocked)}`).join('')
  const blockedArea = `${blockedLine}L${WIDTH},${height}L0,${height}Z`

  const busiestIndex = history.reduce((best, b, i) => (b.total > history[best].total ? i : best), 0)
  const busiest = history[busiestIndex]
  const totals = history.reduce((sum, b) => sum + b.total, 0)
  const blocked = history.reduce((sum, b) => sum + b.blocked, 0)

  return (
    <figure className={`activity ${compact ? 'activity-compact' : ''}`}>
      <figcaption className="activity-head">
        <span className="eyebrow">Last 24 hours</span>
        <span className="activity-legend">
          <span>
            <i className="key key-total" aria-hidden="true" /> queries
          </span>
          <span>
            <i className="key key-blocked" aria-hidden="true" /> blocked
          </span>
          <span className="text-faint">
            busiest {time(busiest.time)} · <span className="activity-peak">{formatCount(busiest.total)}</span>
          </span>
        </span>
      </figcaption>
      <svg
        className="activity-chart"
        viewBox={`0 0 ${WIDTH} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${formatCount(totals)} queries in the last 24 hours, ${formatCount(blocked)} blocked. Busiest at ${time(busiest.time)}.`}
      >
        <path className="activity-area" d={blockedArea} />
        <path className="activity-line" d={totalLine} vectorEffect="non-scaling-stroke" />
        <circle className="activity-dot" cx={x(busiestIndex)} cy={y(busiest.total)} r={4} vectorEffect="non-scaling-stroke" />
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
