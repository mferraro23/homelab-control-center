import { type UptimeBeat } from '../types/Snapshot'

// A monitor's recent response times as a little line, with failed checks as red
// ticks along the bottom. Enough to see "it's been slow lately" from across the room.
function Sparkline({ beats, label }: { beats: UptimeBeat[]; label: string }) {
  if (beats.length < 2) return null
  const width = 100
  const height = 28
  const pings = beats.map((b) => b.pingMs)
  // At least 20 ms tall: a LAN device answering in 0 or 1 ms should read as a flat,
  // healthy line, not a zig-zag of "100% slower".
  const max = Math.max(20, ...pings.filter((p): p is number => p !== null))
  const step = width / (beats.length - 1)
  const y = (p: number) => height - 3 - (p / max) * (height - 6)

  // One path per run of beats that have a ping; a failed check breaks the line.
  let line = ''
  pings.forEach((p, i) => {
    if (p === null) return
    line += `${i === 0 || pings[i - 1] === null ? 'M' : 'L'}${(i * step).toFixed(1)},${y(p).toFixed(1)} `
  })
  const lastIndex = pings.findLastIndex((p) => p !== null)

  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <path className="spark-area" d={`${line}L${(lastIndex * step).toFixed(1)},${height} L0,${height} Z`} />
      <path className="spark-line" d={line} vectorEffect="non-scaling-stroke" />
      {beats.map((b, i) =>
        b.status === 'down' ? <rect key={i} className="spark-down" x={i * step - 1} y={height - 4} width={2} height={4} /> : null,
      )}
    </svg>
  )
}

export default Sparkline
