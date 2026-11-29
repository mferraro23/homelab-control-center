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

// "1.2 / 3.8 GiB (31%)". `used` is null when metrics-server didn't answer, so
// show the capacity alone instead of pretending usage is 0.
export function formatUsage(
  used: number | null,
  total: number,
  format: (n: number) => string,
): string {
  if (used === null) return `${format(total)} (usage unavailable)`
  const percent = total > 0 ? Math.round((used / total) * 100) : 0
  return `${format(used)} / ${format(total)} (${percent}%)`
}
