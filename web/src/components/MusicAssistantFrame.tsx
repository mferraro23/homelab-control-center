// Used by the Music page and the status board's Music tab.
// Music Assistant's own web app, for everything the bar above doesn't do.
function MusicAssistantFrame({ url, compact = false }: { url: string; compact?: boolean }) {
  return (
    <section className={`ma-frame-wrap ${compact ? 'ma-frame-compact' : ''}`} aria-label="Music Assistant">
      <div className="ma-frame-head">
        <h2 className="eyebrow">Music Assistant</h2>
        <a href={url} target="_blank" rel="noreferrer">
          Open in a new tab ↗
        </a>
      </div>
      <iframe className="ma-frame" src={url} title="Music Assistant" allow="autoplay; fullscreen" />
      <p className="hint">
        Blank? This device needs <code>music.lan</code> in Pi-hole and the home certificate trusted, like dash.lan. The
        address can be changed under Settings → Music.
      </p>
    </section>
  )
}

export default MusicAssistantFrame
