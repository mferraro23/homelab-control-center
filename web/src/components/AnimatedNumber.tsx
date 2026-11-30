import { useEffect, useRef, useState } from 'react'

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// A number that glides to its new value instead of jumping, so a wall of stats
// visibly ticks along as Pi-hole answers queries. Skips the animation when the
// device asks for less motion, and the first time it appears (no count-up from 0
// on every page load).
function AnimatedNumber({ value, format, duration = 800 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)

  useEffect(() => {
    const start = from.current
    if (start === value || reducedMotion()) {
      from.current = value
      setShown(value)
      return
    }
    const began = performance.now()
    let frame = 0
    const step = (t: number) => {
      const progress = Math.min(1, (t - began) / duration)
      const eased = 1 - (1 - progress) ** 3 // ease-out: quick start, gentle landing
      const current = start + (value - start) * eased
      from.current = current
      setShown(current)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, duration])

  return <>{format(shown)}</>
}

export default AnimatedNumber
