import AnimatedNumber from '../AnimatedNumber'

const R = 42
const CIRCUMFERENCE = 2 * Math.PI * R

// The share of queries blocked, as a ring that fills to the percentage. Greys out
// while blocking is paused, since the number then describes the past, not now.
function BlockedRing({ percent, active, size = 112 }: { percent: number; active: boolean; size?: number }) {
  const clamped = Math.max(0, Math.min(100, percent))
  return (
    <div className={`ring ${active ? '' : 'is-idle'}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="ring-track" cx="50" cy="50" r={R} />
        <circle
          className="ring-fill"
          cx="50"
          cy="50"
          r={R}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - clamped / 100)}
        />
      </svg>
      <div className="ring-label">
        <span className="ring-value num">
          <AnimatedNumber value={clamped} format={(n) => `${n.toFixed(1)}%`} />
        </span>
        <span className="ring-caption">blocked</span>
      </div>
    </div>
  )
}

export default BlockedRing
