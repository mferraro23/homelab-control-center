import { useEffect, useId, useRef, useState } from 'react'

type Props = {
  message: string // shown when the icon is clicked
  label: string // what a screen reader announces for the button, e.g. "Why rp3 is Unknown"
  align?: 'start' | 'end' | 'center' // which side of the icon the bubble lines up with
}

// A small orange "!" that reveals an error message on click, so problems are
// visible at a glance without long messages cluttering the page.
function IssueIcon({ message, label, align = 'end' }: Props) {
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLSpanElement>(null)
  const bubbleId = useId() // unique id to link the button to its bubble (aria-controls)

  // While open, close on a click anywhere else or on Escape. The listeners are
  // only attached while open, and the cleanup removes them.
  useEffect(() => {
    if (!open) return

    function onPointerDown(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span className="issue" ref={wrapper}>
      {/* A real <button>, so it works with the keyboard (Tab, Enter, Space) for free. */}
      <button
        type="button"
        className="issue-button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={bubbleId}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        !
      </button>
      {open && (
        <span id={bubbleId} role="status" className={`issue-bubble issue-bubble-${align}`}>
          {message}
        </span>
      )}
    </span>
  )
}

export default IssueIcon
