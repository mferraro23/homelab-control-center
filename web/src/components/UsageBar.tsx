type Props = {
  label: string // "CPU" or "Memory"
  percent: number | null // 0 to 100, or null when metrics aren't available
  detail: string // the numbers behind the percentage, e.g. "1.3 GiB of 3.7 GiB"
}

// Bar colour steps up as a node gets busy, so a hot node stands out.
function level(percent: number): 'ok' | 'warn' | 'high' {
  if (percent >= 90) return 'high'
  if (percent >= 75) return 'warn'
  return 'ok'
}

function UsageBar({ label, percent, detail }: Props) {
  return (
    <div className="usage">
      <div className="usage-row">
        <span>{label}</span>
        <span className="usage-percent">{percent === null ? 'n/a' : `${Math.round(percent)}%`}</span>
      </div>
      {/* role="meter" tells assistive tech this is a measurement, like a fuel gauge. */}
      <div
        className="usage-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent === null ? undefined : Math.round(percent)}
        aria-valuetext={percent === null ? 'usage unavailable' : `${Math.round(percent)}%, ${detail}`}
      >
        {percent !== null && (
          <div className={`usage-fill usage-${level(percent)}`} style={{ width: `${percent}%` }} />
        )}
      </div>
      <span className="usage-detail">{detail}</span>
    </div>
  )
}

export default UsageBar
