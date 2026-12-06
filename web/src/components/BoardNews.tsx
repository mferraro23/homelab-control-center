import { useEffect, useState } from 'react'
import { shortAge } from '../format'
import { type NewsItem } from '../types/Snapshot'

// Tech and AI headlines in the board's left column, newest first (NewsConnector picks
// them). It takes whatever height is left; headlines that don't fit are cut off at the
// bottom, like the alerts, rather than making the column scroll. Tapping one opens the
// story in a new tab, so the board stays where it was.
function BoardNews({ items, title = 'Tech news' }: { items: NewsItem[]; title?: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section className="board-news" aria-labelledby="news-heading">
      <h2 id="news-heading" className="eyebrow">
        {title}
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
