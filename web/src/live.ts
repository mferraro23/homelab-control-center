import { HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr'
import { useEffect, useState } from 'react'
import { type Snapshot, type SourceState } from './types/Snapshot'

// One source's data as the views use it. Same shape the polling hook had in
// Phase 2, so the Cluster page and status board didn't need to change.
export type Polled<T> = {
  data: T | null // last good data, kept even if later updates fail
  error: string | null // why the latest update failed; cleared on the next success
  updatedAt: Date | null // when `data` was fetched (by the API's poller)
  configured: boolean // false: the API has no address/token for this source
}

export type Connection = 'connecting' | 'connected' | 'reconnecting'

// Opens the live connection to the API (SignalR at /api/live) and returns the
// latest snapshot the server pushed. Replaces Phase 2's usePolledJson: instead of
// the browser asking every few seconds, the server pushes after each poll.
//
// - The server sends the current snapshot as soon as we connect, so there's no wait.
// - withAutomaticReconnect retries after a dropped connection (API restarted, Wi-Fi
//   blip, new deploy); our retry policy never gives up, which a wall tablet needs.
// - It doesn't retry a *first* connection that fails, so start() does that itself.
export function useLiveSnapshot(): { snapshot: Snapshot; connection: Connection; error: string | null } {
  const [snapshot, setSnapshot] = useState<Snapshot>({})
  const [connection, setConnection] = useState<Connection>('connecting')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const hub = new HubConnectionBuilder()
      .withUrl('/api/live')
      .withAutomaticReconnect({
        // 0 s, 1 s, 2 s, 4 s... up to 30 s between tries, forever.
        nextRetryDelayInMilliseconds: ({ previousRetryCount: n }) =>
          n === 0 ? 0 : Math.min(30_000, 1000 * 2 ** (n - 1)),
      })
      .configureLogging(LogLevel.Warning)
      .build()

    let stopped = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0

    hub.on('snapshot', (next: Snapshot) => {
      setSnapshot(next)
      setError(null)
    })
    hub.onreconnecting((err) => {
      setConnection('reconnecting')
      setError(`Live connection lost${err ? ` (${err.message})` : ''}. Reconnecting…`)
    })
    hub.onreconnected(() => setConnection('connected'))
    hub.onclose(() => {
      // Closed for good (only happens if reconnecting is given up). Start over.
      if (!stopped) void start()
    })

    async function start() {
      if (stopped || hub.state !== HubConnectionState.Disconnected) return
      try {
        await hub.start()
        attempt = 0
        setConnection('connected')
      } catch (err) {
        if (stopped) return
        setConnection('reconnecting')
        setError(`No response from the API (${err instanceof Error ? err.message : String(err)}). Is it running?`)
        retryTimer = setTimeout(start, Math.min(30_000, 1000 * 2 ** attempt++))
      }
    }

    void start()
    return () => {
      stopped = true
      clearTimeout(retryTimer)
      void hub.stop()
    }
  }, [])

  return { snapshot, connection, error }
}

// One source's slice of the snapshot, in the shape the views use. While the live
// connection is down, every source is marked stale with the connection error.
export function fromSource<T>(state: SourceState<T> | undefined, connectionError: string | null): Polled<T> {
  return {
    data: state?.data ?? null,
    error: connectionError ?? state?.error ?? null,
    updatedAt: state?.updatedAt ? new Date(state.updatedAt) : null,
    configured: state?.configured ?? true,
  }
}
