import { type SunInfo } from './types/Snapshot'

// "Lights follow the sun" (components/SunLights.tsx): on if any automation is on,
// since a half-off schedule still changes the lights.
export const sunLightsOn = (sun: SunInfo) => sun.automations.some((a) => a.enabled)

// "4:31 PM" or "16:31", following the clock setting.
export function formatTime(iso: string, clock: '12h' | '24h'): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: clock === '12h' })
}
