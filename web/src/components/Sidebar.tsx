// The admin layout's navigation. Pi-hole, Uptime and Home are placeholders for
// Phase 4: shown so the shape of the app is clear, but not clickable yet.
function Sidebar({ active }: { active: 'cluster' | 'settings' }) {
  return (
    <nav className="sidebar" aria-label="Main">
      <a className="brand" href="#/">
        <BrandMark />
        Homelab
      </a>
      <div className="nav-group">
        <a href="#/" className="nav-item" aria-current={active === 'cluster' ? 'page' : undefined}>
          Cluster
        </a>
        {['Pi-hole', 'Uptime', 'Home'].map((name) => (
          <span key={name} className="nav-item nav-soon" aria-disabled="true">
            {name}
            <small>Phase 4</small>
          </span>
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
