import type React from 'react'
import { useEffect, useState } from 'react'

// Used by the Music page and the status board's Music tab.
// Music Assistant's own web app, for everything the bar above doesn't do.
//
// The frame stays hidden behind a dark placeholder until it's known to be good, so
// the screen never shows a white box:
//  1. A quick background request checks this device can reach Music Assistant at
//     all. It can't read the answer (another site), but it fails outright when the
//     address doesn't resolve or the certificate isn't trusted, which is exactly
//     when the frame would show the browser's white error page.
//  2. Once reachable, the frame shows as soon as it has loaded.
//  3. If it's still not up after 10 s, the placeholder says what usually causes that.
//
// Music Assistant has its own sign-in, which ends when it updates (2.11 changed its
// tokens). "Sign in with Home Assistant" can't work in here: HA refuses to be shown
// inside another page. The note under the header says what does.
type Reach = { url: string; ok: boolean }

function MusicAssistantFrame({
  url,
  compact = false,
  status,
}: {
  url: string
  compact?: boolean
  status?: React.ReactNode // MusicAssistantStatus: up, down, updating
}) {
  const [reach, setReach] = useState<Reach | null>(null)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [slowUrl, setSlowUrl] = useState<string | null>(null)
  const reachable = reach?.url === url ? reach.ok : null // null: still checking
  const loaded = loadedUrl === url
  const slow = slowUrl === url

  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { mode: 'no-cors', cache: 'no-store', signal: controller.signal })
      .then(() => setReach({ url, ok: true }))
      .catch(() => {
        if (!controller.signal.aborted) setReach({ url, ok: false })
      })
    const timer = setTimeout(() => setSlowUrl(url), 10_000)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [url])

  const showFrame = reachable === true && loaded

  return (
    <section className={`ma-frame-wrap ${compact ? 'ma-frame-compact' : ''}`} aria-label="Music Assistant">
      <div className="ma-frame-head">
        <h2 className="eyebrow">Music Assistant</h2>
        {status}
        <a className="ma-frame-open" href={url} target="_blank" rel="noreferrer">
          Open in a new tab ↗
        </a>
      </div>
      <details className="ma-signin">
        <summary>Asked to sign in?</summary>
        <p>
          Music Assistant signs everyone out when it updates. Sign in here with your Music Assistant username and password:
          &ldquo;Sign in with Home Assistant&rdquo; can&apos;t work inside the dashboard, because Home Assistant won&apos;t open
          inside another page. To use your Home Assistant account instead,{' '}
          <a href={url} target="_blank" rel="noreferrer">
            open Music Assistant in a new tab
          </a>{' '}
          and sign in there. Each device signs in once.
        </p>
      </details>
      <div className="ma-frame-box">
        {reachable !== false && (
          <iframe
            className={`ma-frame ${showFrame ? 'is-loaded' : ''}`}
            src={url}
            title="Music Assistant"
            allow="autoplay; fullscreen"
            onLoad={() => setLoadedUrl(url)}
          />
        )}
        {!showFrame && (
          <div className={`ma-frame-placeholder ${reachable === false ? 'is-standalone' : ''}`} role="status">
            {reachable === false || slow ? (
              <>
                <span>{reachable === false ? "This device can't reach Music Assistant." : "Music Assistant isn't loading."}</span>
                <span className="ma-frame-placeholder-hint">
                  It needs <code>music.lan</code> in Pi-hole and the home certificate trusted, like dash.lan. Try{' '}
                  <a href={url} target="_blank" rel="noreferrer">
                    opening it in a new tab
                  </a>{' '}
                  to see the browser's own message. The address can be changed under Music settings at the bottom of this page.
                </span>
              </>
            ) : (
              <span>Loading Music Assistant…</span>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

export default MusicAssistantFrame
