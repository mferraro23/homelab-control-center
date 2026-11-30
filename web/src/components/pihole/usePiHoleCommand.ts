import { useCallback, useEffect, useState } from 'react'
import { ApiError, postCommand } from '../../api'

// Sends one Pi-hole command and tracks it: busy while it runs, the API's reason if
// it failed. A 401 means the dashboard sign-in is gone (the API restarted, say), so
// it tells the app to re-check, which shows the sign-in hint again.
export function usePiHoleCommand(onSignedOut: () => void) {
  const [busy, setBusy] = useState<string | null>(null) // which command is running
  const [error, setError] = useState<string | null>(null)

  // An old error goes away by itself, so the screen doesn't stay red forever.
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), 8000)
    return () => clearTimeout(timer)
  }, [error])

  const run = useCallback(
    async (key: string, url: string, body?: unknown): Promise<boolean> => {
      setBusy(key)
      setError(null)
      try {
        await postCommand(url, body)
        return true
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setError('Signed out (the API may have restarted). Sign in again under Settings.')
          onSignedOut()
        } else {
          setError(err instanceof Error ? err.message : String(err))
        }
        return false
      } finally {
        setBusy(null)
      }
    },
    [onSignedOut],
  )

  return { busy, error, run }
}

// The current time, updated every `ms` while `active`. For countdowns, without
// re-rendering the whole page every second when nothing is counting down.
export function useNow(active: boolean, ms = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(timer)
  }, [active, ms])
  return now
}
