import { useEffect, useRef } from 'react'

// For sliders that send while you drag (brightness, volume): at most one call per
// `ms`, and always the latest value last, so it's smooth without flooding Home
// Assistant (or a cloud service behind it).
export function useThrottled<T>(send: (value: T) => void, ms = 350): (value: T) => void {
  const last = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latestSend = useRef(send)
  useEffect(() => {
    latestSend.current = send
  })
  useEffect(() => () => clearTimeout(timer.current), [])
  return (value: T) => {
    clearTimeout(timer.current)
    const wait = Math.max(0, ms - (Date.now() - last.current))
    timer.current = setTimeout(() => {
      last.current = Date.now()
      latestSend.current(value)
    }, wait)
  }
}
