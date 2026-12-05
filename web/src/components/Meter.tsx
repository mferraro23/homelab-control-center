type Props = {
  label: string // what is measured, for screen readers ("rp1 CPU")
  percent: number | null // 0 to 100, or null when there's no data
}

// A thin usage bar. Colour steps up as usage rises, so a busy node stands out
// even when the numbers are too small to read from across the room.
function Meter({ label, percent }: Props) {
  const level = percent === null ? '' : percent >= 90 ? 'high' : percent >= 75 ? 'warn' : ''
  return (
    <div
      className="meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent === null ? undefined : Math.round(percent)}
      aria-valuetext={percent === null ? 'no data' : undefined}
    >
      {/* Scaled, not resized: the bar glides on the GPU without re-laying-out the page. */}
      {percent !== null && <i className={level} style={{ transform: `scaleX(${Math.min(100, percent) / 100})` }} />}
    </div>
  )
}

export default Meter
