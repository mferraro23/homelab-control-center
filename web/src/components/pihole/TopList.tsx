import { formatCount } from '../../format'
import { type PiHoleCount } from '../../types/Snapshot'

// A ranked list with a bar behind each count, so the leader stands out at a glance.
function TopList({ title, items, tone, limit = 6 }: { title: string; items: PiHoleCount[]; tone: 'blocked' | 'clients'; limit?: number }) {
  const shown = items.slice(0, limit)
  const max = Math.max(1, ...shown.map((i) => i.count))
  return (
    <section className={`top top-${tone}`}>
      <h2 className="eyebrow">{title}</h2>
      {shown.length === 0 ? (
        <p className="empty">No data yet.</p>
      ) : (
        <ol className="top-list">
          {shown.map((item) => (
            <li key={item.name} className="top-item">
              <i className="top-bar" style={{ width: `${(item.count / max) * 100}%` }} aria-hidden="true" />
              <span className="top-name mono">{item.name}</span>
              <span className="top-count num">{formatCount(item.count)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export default TopList
