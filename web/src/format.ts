// Turn the raw numbers from the API into text a person can read.
// The API sends memory in bytes and CPU in cores (e.g. 0.137 = 13.7% of one core),
// and leaves formatting to the UI on purpose: the UI decides how to display, the
// API just reports facts.

const BYTES_PER_GIB = 1024 ** 3

export function formatGiB(bytes: number): string {
  return `${(bytes / BYTES_PER_GIB).toFixed(1)} GiB`
}

export function formatCores(cores: number): string {
  // Capacity is a whole number ("4"); usage is fractional ("0.14").
  return Number.isInteger(cores) ? String(cores) : cores.toFixed(2)
}

// "45 s ago", "3 min ago", "2 h ago". `now` is passed in so the caller decides
// when time is measured (each render), which keeps this function pure.
export function formatAgo(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return `${seconds} s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

// 0 to 100. `used` is null when metrics-server didn't answer, and that stays null
// instead of becoming 0%, which would falsely claim the node is idle.
export function percentOf(used: number | null, total: number): number | null {
  if (used === null || total <= 0) return null
  return Math.min(100, (used / total) * 100)
}

// 12345 -> "12,345"; 1234567 -> "1.2M". Big counts only need to be roughly right.
export function formatCount(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n.toLocaleString()
}

// "now", "25m", "3h", "2d": short, so the source name and age fit on one line.
export function shortAge(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000))
  if (minutes < 2) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`
}
