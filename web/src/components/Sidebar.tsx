export type Page = 'cluster' | 'pihole' | 'uptime' | 'home' | 'music' | 'settings'

const PAGES: { page: Page; href: string; label: string }[] = [
  { page: 'cluster', href: '#/', label: 'Cluster' },
  { page: 'pihole', href: '#/pihole', label: 'Pi-hole' },
  { page: 'uptime', href: '#/uptime', label: 'Uptime' },
  { page: 'home', href: '#/home', label: 'Home' },
  { page: 'music', href: '#/music', label: 'Music' },
]

// The admin layout's navigation.
function Sidebar({ active }: { active: Page }) {
  return (
    <nav className="sidebar" aria-label="Main">
      <a className="brand" href="#/">
        <BrandMark />
        Homelab
      </a>
      <div className="nav-group">
        {PAGES.map(({ page, href, label }) => (
          <a key={page} href={href} className="nav-item" aria-current={active === page ? 'page' : undefined}>
            {label}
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
