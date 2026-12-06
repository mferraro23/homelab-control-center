import { useEffect, useState } from 'react'
import { type Connection } from '../live'
import { NAV_LABELS, type NavPage } from '../settings'

export type Page = NavPage | 'settings'

type Props = {
  active: Page
  order: NavPage[] // saved per device (Settings → Sidebar order)
  onReorder: (order: NavPage[]) => void
  connection: Connection // the live connection to the API, shown at the bottom
  issues?: Partial<Record<NavPage, number>> // a red count next to a page (e.g. nodes not Ready)
}

// The admin layout's navigation, in the order this device saved. Drag an item to
// move it (mouse); on touch screens or with the keyboard, use Settings → Sidebar order.
function Sidebar({ active, order, onReorder, connection, issues = {} }: Props) {
  const [dragging, setDragging] = useState<NavPage | null>(null)
  const [over, setOver] = useState<NavPage | null>(null)

  function drop(target: NavPage) {
    if (dragging && dragging !== target) onReorder(moveBefore(order, dragging, target))
    setDragging(null)
    setOver(null)
  }

  return (
    <nav className="sidebar" aria-label="Main">
      <a className="brand" href="#/">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-name">Homelab Control</span>
          <span className="brand-host">{window.location.hostname}</span>
        </span>
      </a>
      <div className="nav-group">
        {order.map((page) => (
          <a
            key={page}
            href={`#/${page}`}
            className={`nav-item ${over === page && dragging !== page ? 'nav-drop' : ''} ${dragging === page ? 'nav-dragging' : ''}`}
            aria-current={active === page ? 'page' : undefined}
            draggable
            title="Drag to reorder"
            onDragStart={(event) => {
              setDragging(page)
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', page) // Firefox won't start a drag without data
            }}
            onDragOver={(event) => {
              event.preventDefault() // allows dropping here
              setOver(page)
            }}
            onDragLeave={() => setOver((current) => (current === page ? null : current))}
            onDrop={(event) => {
              event.preventDefault()
              drop(page)
            }}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
          >
            <NavIcon page={page} />
            <span className="nav-label">{NAV_LABELS[page]}</span>
            {(issues[page] ?? 0) > 0 && (
              <span className="nav-badge num" aria-label={`${issues[page]} need attention`}>
                {issues[page]}
              </span>
            )}
          </a>
        ))}
      </div>
      <a
        href="#/settings"
        className="nav-item nav-settings"
        aria-current={active === 'settings' ? 'page' : undefined}
      >
        <NavIcon page="settings" />
        <span className="nav-label">Settings</span>
      </a>
      <LivePill connection={connection} />
    </nav>
  )
}

// Moves `item` to where `target` is: dragging down puts it after the target,
// dragging up puts it before, which is what the drop line under the cursor suggests.
function moveBefore(order: NavPage[], item: NavPage, target: NavPage): NavPage[] {
  const from = order.indexOf(item)
  const to = order.indexOf(target)
  const next = order.filter((p) => p !== item)
  next.splice(to, 0, item)
  return from === to ? order : next
}

// A rounded square with a plus: the control center's mark.
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" {...STROKE} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M12 7v10M7 12h10" />
    </svg>
  )
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

// One line icon per page, all on the same 24px grid and stroke.
export function NavIcon({ page }: { page: Page }) {
  const paths: Record<Page, React.ReactNode> = {
    home: (
      <>
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
      </>
    ),
    music: (
      <>
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </>
    ),
    sports: (
      <>
        <path d="M8 21h8M12 17v4" />
        <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
        <path d="M17 6h3v1a3 3 0 0 1-3 3M7 6H4v1a3 3 0 0 0 3 3" />
      </>
    ),
    pihole: (
      <>
        <path d="M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6l7-3z" />
        <path d="M9 12l2 2 4-4" />
      </>
    ),
    uptime: <polyline points="3 12 7 12 10 5 14 19 17 12 21 12" />,
    cluster: (
      <>
        <rect x="3" y="4" width="18" height="6" rx="2" />
        <rect x="3" y="14" width="18" height="6" rx="2" />
        <line x1="7" y1="7" x2="7.01" y2="7" />
        <line x1="7" y1="17" x2="7.01" y2="17" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
      </>
    ),
  }
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...STROKE} aria-hidden="true">
      {paths[page]}
    </svg>
  )
}

// "● k3s live 21:42" at the bottom: whether the push connection is up, and the time.
function LivePill({ connection }: { connection: Connection }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(timer)
  }, [])
  const live = connection === 'connected'
  return (
    <div className={`live-pill ${live ? '' : 'is-down'}`} role="status">
      <span className="pulse-dot" aria-hidden="true" />
      <span className="live-label">{live ? 'k3s live' : connection === 'connecting' ? 'Connecting' : 'Reconnecting'}</span>
      <time className="live-time num" dateTime={now.toISOString()}>
        {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
      </time>
    </div>
  )
}

export default Sidebar
