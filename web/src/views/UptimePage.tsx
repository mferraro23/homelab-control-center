import { useState } from 'react'
import MonitorSettings from '../components/MonitorSettings'
import PageSettings from '../components/PageSettings'
import { SourceMessage, UpdatedAt } from '../components/SourceStatus'
import UptimeList from '../components/UptimeList'
import { type Polled } from '../live'
import { type Settings } from '../settings'
import { type UptimeSummary } from '../types/Snapshot'
import { ApiState } from './ClusterPage'
import { type Health } from './types'

type Props = {
  health: Polled<Health>
  uptime: Polled<UptimeSummary> // without the monitors hidden on this device
  allUptime: Polled<UptimeSummary> // every monitor, for the show/hide list
  hidden: number[]
  update: (changes: Partial<Settings>) => void
}

// Uptime Kuma's monitors, read from its status page, one row each (the same list as
// the board): healthy ones stay quiet, a down monitor turns orange and says why.
function UptimePage({ health, uptime, allUptime, hidden, update }: Props) {
  const hiddenCount = (allUptime.data?.monitors.length ?? 0) - (uptime.data?.monitors.length ?? 0)
  // Open from the "hidden" chip as well as by its own heading.
  const [settingsOpen, setSettingsOpen] = useState(false)
  const openSettings = () => {
    setSettingsOpen(true)
    requestAnimationFrame(() => document.querySelector('.page-settings')?.scrollIntoView({ behavior: 'smooth' }))
  }
  const monitors = uptime.data?.monitors ?? []
  const up = monitors.filter((m) => m.status === 'up').length

  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-title">
            <span className="page-tag tag-mint">Uptime Kuma</span>
            <h1>Uptime</h1>
          </div>
          <p className="subtitle">
            Monitors on Uptime Kuma's “{uptime.data?.title ?? 'status'}” page
          </p>
        </div>
        <div className="page-meta">
          <ApiState health={health} />
          <UpdatedAt name="Uptime Kuma" source={uptime} />
        </div>
      </header>

      {monitors.length > 0 && (
        <span className="chip count num">
          {up} of {monitors.length} up
        </span>
      )}
      {hiddenCount > 0 && (
        <button type="button" className="chip count hidden-note" onClick={openSettings}>
          {hiddenCount} hidden · change below
        </button>
      )}

      <SourceMessage name="Uptime Kuma" source={uptime} />
      {uptime.data && monitors.length === 0 && (
        <p className="empty">
          {hiddenCount > 0
            ? 'Every monitor is hidden on this device. Show them again in Uptime settings below.'
            : 'This status page has no monitors. Add some to it in Uptime Kuma.'}
        </p>
      )}

      {monitors.length > 0 && (
        <UptimeList monitors={monitors} asOf={uptime.updatedAt} detailed />
      )}

      <PageSettings title="Uptime settings" open={settingsOpen} onOpenChange={setSettingsOpen}>
        <MonitorSettings uptime={allUptime} hidden={hidden} update={update} />
      </PageSettings>
    </>
  )
}

export default UptimePage
