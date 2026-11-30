import { useEffect, useRef, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { rgbCss } from '../home'
import { type HomeEntity, type LightCommand, type LightState } from '../types/Snapshot'
import IssueIcon from './IssueIcon'

// Brightness, color, white and effects for one light, shown under its row on the
// Home page. Only the parts the light supports appear. Every change goes to
// POST /api/home/entities/<id>/light, which checks it against what the light can do.

const SWATCHES: { name: string; rgb: [number, number, number] }[] = [
  { name: 'Red', rgb: [255, 40, 40] },
  { name: 'Orange', rgb: [255, 140, 0] },
  { name: 'Yellow', rgb: [255, 220, 40] },
  { name: 'Green', rgb: [40, 220, 80] },
  { name: 'Teal', rgb: [0, 200, 180] },
  { name: 'Blue', rgb: [40, 90, 255] },
  { name: 'Purple', rgb: [150, 60, 255] },
  { name: 'Pink', rgb: [255, 80, 180] },
]

const toHex = (rgb: [number, number, number]) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

// Sliders send while you drag, but at most one request per 350 ms, plus the final
// value when you let go: smooth without flooding Home Assistant (or Govee's cloud).
function useThrottledSend(send: (command: LightCommand) => void) {
  const last = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (command: LightCommand) => {
    clearTimeout(timer.current)
    const wait = Math.max(0, 350 - (Date.now() - last.current))
    timer.current = setTimeout(() => {
      last.current = Date.now()
      send(command)
    }, wait)
  }
}

export function LightPanel({ entity, light, onSignedOut }: { entity: HomeEntity; light: LightState; onSignedOut: () => void }) {
  const [error, setError] = useState<string | null>(null)
  // Slider positions while dragging; otherwise they follow the light's real state.
  const [brightness, setBrightness] = useState<number | null>(null)
  const [kelvin, setKelvin] = useState<number | null>(null)

  async function send(command: LightCommand) {
    setError(null)
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(entity.entityId)}/light`, command)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('Signed out (the API may have restarted). Sign in again under Settings.')
        onSignedOut()
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
  }
  const sendThrottled = useThrottledSend((command) => void send(command))

  const shownBrightness = brightness ?? light.brightness ?? 100
  const shownKelvin = kelvin ?? light.colorTempKelvin ?? Math.round((light.minKelvin + light.maxKelvin) / 2)
  const label = entity.name

  return (
    <div className="light-panel">
      {error && (
        <p className="text-warn light-error">
          <IssueIcon label={`Why ${label} didn't change`} message={error} align="start" /> Couldn&apos;t change it
        </p>
      )}

      {light.canDim && (
        <label className="light-row">
          <span className="light-label">Brightness</span>
          <input
            type="range"
            min={1}
            max={100}
            value={shownBrightness}
            aria-label={`${label} brightness`}
            onChange={(event) => {
              const pct = Number(event.target.value)
              setBrightness(pct)
              sendThrottled({ brightnessPct: pct })
            }}
            onPointerUp={() => setBrightness(null)}
            onBlur={() => setBrightness(null)}
          />
          <span className="num light-value">{shownBrightness}%</span>
        </label>
      )}

      {light.canColor && (
        <div className="light-row">
          <span className="light-label">Color</span>
          <div className="swatches" role="group" aria-label={`${label} color`}>
            {SWATCHES.map((swatch) => (
              <button
                key={swatch.name}
                type="button"
                className="swatch"
                style={{ background: rgbCss(swatch.rgb) }}
                aria-label={swatch.name}
                title={swatch.name}
                onClick={() => void send({ rgb: swatch.rgb })}
              />
            ))}
            <label className="swatch swatch-custom" title="Any color">
              <span className="sr-only">Pick any color for {label}</span>
              <input
                type="color"
                value={toHex(light.rgb ?? [255, 255, 255])}
                onChange={(event) => sendThrottled({ rgb: fromHex(event.target.value) })}
              />
            </label>
          </div>
        </div>
      )}

      {light.canWhite && (
        <label className="light-row">
          <span className="light-label">White</span>
          <input
            type="range"
            className="kelvin"
            min={light.minKelvin}
            max={light.maxKelvin}
            step={100}
            value={shownKelvin}
            aria-label={`${label} white temperature`}
            onChange={(event) => {
              const k = Number(event.target.value)
              setKelvin(k)
              sendThrottled({ colorTempKelvin: k })
            }}
            onPointerUp={() => setKelvin(null)}
            onBlur={() => setKelvin(null)}
          />
          <span className="num light-value">{light.colorTempKelvin || kelvin ? `${shownKelvin} K` : '–'}</span>
        </label>
      )}

      {light.effects.length > 0 && (
        <label className="light-row">
          <span className="light-label">{light.effects.length > 15 ? 'Scene' : 'Effect'}</span>
          <select
            className="select"
            value={light.effect && light.effects.includes(light.effect) ? light.effect : ''}
            aria-label={`${label} effect`}
            onChange={(event) => event.target.value && void send({ effect: event.target.value })}
          >
            <option value="">None</option>
            {light.effects.map((effect) => (
              <option key={effect} value={effect}>
                {effect.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
