import { type Polled } from './live'
import { type HomeSummary, type PiHoleSummary, type UptimeMonitor, type UptimeSummary } from './types/Snapshot'

// Facts about the Phase 4 sources, shared by their pages and the status board
// (the same role cluster.ts plays for nodes).

// Down is a problem. Pending (Kuma is retrying) and maintenance are not, yet.
export function needsAttention(monitor: UptimeMonitor): boolean {
  return monitor.status === 'down'
}

export function monitorLabel(monitor: UptimeMonitor): string {
  switch (monitor.status) {
    case 'up':
      return 'Up'
    case 'down':
      return 'Down'
    case 'pending':
      return 'Retrying'
    case 'maintenance':
      return 'Maintenance'
    default:
      return 'No data'
  }
}

export type Alert = { key: string; title: string; problem: string; detail: string }

// Everything outside the cluster that needs a person, for the status board's
// "Needs attention" list. Sources that aren't set up are left out: not having
// Home Assistant connected yet isn't an emergency.
export function serviceAlerts(
  pihole: Polled<PiHoleSummary>,
  uptime: Polled<UptimeSummary>,
  home: Polled<HomeSummary>,
): Alert[] {
  const alerts: Alert[] = []

  if (pihole.configured) {
    if (pihole.data && !pihole.data.blockingEnabled) {
      const timer = pihole.data.blockingTimerSeconds
      alerts.push({
        key: 'pihole-off',
        title: 'Pi-hole',
        problem: timer ? 'paused' : 'not blocking',
        detail: timer
          ? `Ad blocking comes back on in about ${Math.max(1, Math.round(timer / 60))} min.`
          : 'Ad blocking is turned off until someone resumes it.',
      })
    }
    if (pihole.error) {
      alerts.push({ key: 'pihole-error', title: 'Pi-hole', problem: pihole.data ? 'data is stale' : 'unreachable', detail: pihole.error })
    }
  }

  if (uptime.configured) {
    for (const monitor of uptime.data?.monitors.filter(needsAttention) ?? []) {
      alerts.push({
        key: `monitor-${monitor.id}`,
        title: monitor.name,
        problem: 'down',
        detail: monitor.message ?? 'Uptime Kuma reports it down.',
      })
    }
    if (uptime.error) {
      alerts.push({ key: 'uptime-error', title: 'Uptime Kuma', problem: uptime.data ? 'data is stale' : 'unreachable', detail: uptime.error })
    }
  }

  if (home.configured && home.error) {
    alerts.push({ key: 'home-error', title: 'Home Assistant', problem: home.data ? 'data is stale' : 'unreachable', detail: home.error })
  }

  return alerts
}
