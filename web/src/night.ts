import { useCallback, useEffect, useState } from 'react'

// Night mode for the wall board: when it's night, the board shows a dim clock on
// black instead of every panel, so the tablet doesn't light up the room.
//
// - Scheduled: between nightStart and nightEnd (Settings → This device → Wall display). A tap
//   shows the full board for PEEK_MS, then it goes dark again.
// - Now: the moon button on the board starts it right away, until the next
//   nightEnd. A tap ends it (you asked for it, so you can take it back).

export const PEEK_MS = 2 * 60_000

// "22:30" -> 1350, minutes after midnight.
export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

// Whether `now` falls in the window. A window can cross midnight (22:00 to 07:00).
// Start == end means no window at all, rather than all day.
export function inWindow(now: Date, start: string, end: string): boolean {
  const minute = now.getHours() * 60 + now.getMinutes()
  const s = minutesOf(start)
  const e = minutesOf(end)
  if (s === e) return false
  return s < e ? minute >= s && minute < e : minute >= s || minute < e
}

// The next time the clock reads `end` after `now` (today or tomorrow).
export function nextTime(now: Date, end: string): Date {
  const next = new Date(now)
  next.setHours(0, minutesOf(end), 0, 0)
  if (next <= now) next.setDate(next.getDate() + 1)
  return next
}

type Options = { enabled: boolean; start: string; end: string }

export function useNightMode({ enabled, start, end }: Options) {
  const [now, setNow] = useState(() => new Date())
  const [peekUntil, setPeekUntil] = useState<number | null>(null)
  const [forcedUntil, setForcedUntil] = useState<number | null>(null)

  // A check every 15 s is plenty: the change happens on the minute.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(timer)
  }, [])

  const t = now.getTime()
  const forced = forcedUntil !== null && t < forcedUntil
  const scheduled = enabled && inWindow(now, start, end)
  const peeking = peekUntil !== null && t < peekUntil
  const night = (forced || scheduled) && !peeking

  // A tap on the dark screen: end a manual night, or peek at a scheduled one.
  // Taps while peeking keep the board up a little longer.
  const wake = useCallback(() => {
    const at = Date.now()
    setNow(new Date(at))
    if (forcedUntil !== null && at < forcedUntil) {
      setForcedUntil(null)
      if (!(enabled && inWindow(new Date(at), start, end))) return
    }
    setPeekUntil(at + PEEK_MS)
  }, [forcedUntil, enabled, start, end])

  const sleepNow = useCallback(() => {
    const at = new Date()
    setNow(at)
    setPeekUntil(null)
    setForcedUntil(nextTime(at, end).getTime())
  }, [end])

  return { night, peeking: peeking && (forced || scheduled), wake, sleepNow }
}
