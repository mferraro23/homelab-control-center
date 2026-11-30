import { useCallback, useEffect, useState } from 'react'
import { ApiError, getJson, postCommand } from './api'

// Whether this browser may use the controls (light toggles). Viewing never needs a
// sign-in; only commands do. The API holds the truth in an HttpOnly cookie that
// JavaScript can't read, so we ask it: GET /api/auth/me.
export type Auth = {
  checked: boolean // false until the API has answered once
  controlsEnabled: boolean // false: the API has no Auth__Password, so controls are off
  signedIn: boolean
  signIn: (password: string) => Promise<string | null> // null on success, else why not
  signOut: () => Promise<void>
  refresh: () => void // re-ask the API, e.g. after a command came back 401
}

type Me = { controlsEnabled: boolean; signedIn: boolean }

export function useAuth(): Auth {
  const [me, setMe] = useState<Me & { checked: boolean }>({ checked: false, controlsEnabled: false, signedIn: false })
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    getJson<Me>('/api/auth/me', controller.signal)
      .then((answer) => setMe({ ...answer, checked: true }))
      .catch(() => {
        // API unreachable: the live connection already says so. Leave controls off.
      })
    return () => controller.abort()
  }, [version])

  const signIn = useCallback(
    async (password: string) => {
      try {
        await postCommand('/api/auth/login', { password })
        refresh()
        return null
      } catch (err) {
        if (err instanceof ApiError && err.status === 429) return 'Too many tries. Wait a minute and try again.'
        return err instanceof Error ? err.message : String(err)
      }
    },
    [refresh],
  )

  const signOut = useCallback(async () => {
    await postCommand('/api/auth/logout').catch(() => {})
    refresh()
  }, [refresh])

  return { ...me, signIn, signOut, refresh }
}
