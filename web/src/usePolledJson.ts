import { useEffect, useState } from 'react'
import { getJson } from './api'

export type Polled<T> = {
  data: T | null // last successful response, kept even if a later poll fails
  error: string | null // error from the most recent poll, cleared on the next success
  updatedAt: Date | null // when `data` was fetched
}

// Fetch `url` now, then again every `intervalMs` until the component unmounts.
//
// A stopgap for live data until Phase 4, where the server pushes changes over
// SignalR and this hook goes away. Design choices:
// - setTimeout after each response, not setInterval: if the API is slow, polls
//   wait for each other instead of piling up.
// - Skips polling while the tab is hidden, and refreshes as soon as it's shown again.
// - On failure, keeps the last good data so the page can show it as stale.
export function usePolledJson<T>(url: string, intervalMs: number): Polled<T> {
  const [state, setState] = useState<Polled<T>>({ data: null, error: null, updatedAt: null })

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false

    async function poll() {
      clearTimeout(timer)
      if (inFlight || signal.aborted) return

      if (document.visibilityState === 'visible') {
        inFlight = true
        try {
          const data = await getJson<T>(url, signal)
          setState({ data, error: null, updatedAt: new Date() })
        } catch (err) {
          if (signal.aborted) return // our own cleanup, not a failure
          const error = err instanceof Error ? err.message : String(err)
          setState((prev) => ({ ...prev, error }))
        } finally {
          inFlight = false
        }
      }

      if (!signal.aborted) timer = setTimeout(poll, intervalMs)
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void poll()
    }

    void poll()
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [url, intervalMs])

  return state
}
