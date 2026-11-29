import { useEffect, useState } from 'react'

// Browsers only offer the Screen Wake Lock API on secure pages: HTTPS, or localhost.
// http://dash.lan doesn't qualify until the Phase 3 HTTPS add-on.
export const wakeLockSupported =
  typeof navigator !== 'undefined' && 'wakeLock' in navigator && window.isSecureContext

// Keep the screen on while `enabled` is true, for a wall-mounted tablet.
// Returns whether the lock is currently held.
export function useWakeLock(enabled: boolean): boolean {
  const [held, setHeld] = useState(false)

  useEffect(() => {
    if (!enabled || !wakeLockSupported) return

    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    async function acquire() {
      try {
        sentinel = await navigator.wakeLock.request('screen')
        if (cancelled) {
          await sentinel.release()
          return
        }
        setHeld(true)
        sentinel.addEventListener('release', () => setHeld(false))
      } catch {
        setHeld(false) // e.g. battery saver is on; the browser said no
      }
    }

    // The browser releases the lock whenever the page is hidden,
    // so ask again each time it becomes visible.
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void acquire()
    }

    void acquire()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibilityChange)
      void sentinel?.release()
      setHeld(false)
    }
  }, [enabled])

  return held
}
