import { useEffect, useState } from 'react'
import { type NewsItem } from '../types/Snapshot'

// "now", "25m", "3h", "2d": short, so the source name and age fit on one line.
function shortAge(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000))
  if (minutes < 2) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`
}

// Tech and AI headlines in the board's left column, newest first (NewsConnector picks
// them). It takes whatever height is left; headlines that don't fit are cut off at the
// bottom, like the alerts, rather than making the column scroll. Tapping one opens the
// story in a new tab, so the board stays where it was.
function BoardNews({ items }: { items: NewsItem[] }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section className="board-news" aria-labelledby="news-heading">
      <h2 id="news-heading" className="eyebrow">
        Tech news
      </h2>
      <ul>
        {items.map((item) => (
          <li key={item.url}>
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              <span className="board-news-title">{item.title}</span>
              <span className="board-news-meta">
                {item.source} · {shortAge(item.published, now)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default BoardNews
