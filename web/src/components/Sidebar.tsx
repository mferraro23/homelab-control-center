import { useState } from 'react'
import { NAV_LABELS, type NavPage } from '../settings'

export type Page = NavPage | 'settings'

type Props = {
  active: Page
  order: NavPage[] // saved per device (Settings → Sidebar)
  onReorder: (order: NavPage[]) => void
}

// The admin layout's navigation, in the order this device saved. Drag an item to
// move it (mouse); on touch screens or with the keyboard, use Settings → Sidebar.
function Sidebar({ active, order, onReorder }: Props) {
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
        Homelab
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
            {NAV_LABELS[page]}
          </a>
        ))}
      </div>
      <a
        href="#/settings"
        className="nav-item nav-settings"
        aria-current={active === 'settings' ? 'page' : undefined}
      >
        Settings
      </a>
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

// Nine dots, four of them dimmed: a cluster with some nodes busy.
function BrandMark() {
  const dim = new Set([5, 6, 8])
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <circle
          key={i}
          cx={3 + (i % 3) * 6}
          cy={3 + Math.floor(i / 3) * 6}
          r="1.8"
          fill="currentColor"
          opacity={dim.has(i) ? 0.35 : 1}
        />
      ))}
    </svg>
  )
}

export default Sidebar
