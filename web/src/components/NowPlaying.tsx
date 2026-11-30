import { useEffect, useState } from 'react'
import { ApiError, postCommand } from '../api'
import { stateLabel } from '../home'
import { type HomeEntity } from '../types/Snapshot'
import { useThrottled } from '../useThrottled'
import IssueIcon from './IssueIcon'

// The now-playing bar: artwork, title, progress, previous/play/next, volume, and
// which speaker it controls. Used by the Music page and the status board's Music tab.
function NowPlaying({
  player,
  players,
  onSelect,
  canControl,
  showSignInHint,
  onSignedOut,
}: {
  player: HomeEntity
  players: HomeEntity[]
  onSelect: (entityId: string) => void
  canControl: boolean
  showSignInHint: boolean
  onSignedOut: () => void
}) {
  const media = player.media
  const [error, setError] = useState<string | null>(null)
  const [volume, setVolume] = useState<number | null>(null) // while dragging
  const active = player.state === 'playing' || player.state === 'paused'
  const playing = player.state === 'playing'

  async function send(action: string, value?: number) {
    setError(null)
    try {
      await postCommand(`/api/home/entities/${encodeURIComponent(player.entityId)}/media`, { action, volume: value })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError('Signed out (the API may have restarted). Sign in again under Settings.')
        onSignedOut()
      } else {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
  }
  const sendVolume = useThrottled<number>((v) => void send('volume', v))

  const shownVolume = volume ?? media?.volume ?? 0
  const subtitle = [media?.artist, media?.album].filter(Boolean).join(' · ')

  return (
    <section className="now-playing" aria-label="Now playing">
      <Artwork player={player} />

      <div className="np-main">
        <div className="np-text">
          <span className="np-title">{active && media?.title ? media.title : 'Nothing playing'}</span>
          <span className="np-sub">{active && subtitle ? subtitle : `${player.name} is ${stateLabel(player.state).toLowerCase()}`}</span>
        </div>

        {active && <Progress player={player} />}

        <div className="np-controls">
          {canControl ? (
            <>
              <button type="button" className="icon-button" aria-label="Previous track" onClick={() => void send('previous')}>
                <SkipIcon back />
              </button>
              <button
                type="button"
                className="icon-button icon-button-primary"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={() => void send('play_pause')}
              >
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button type="button" className="icon-button" aria-label="Next track" onClick={() => void send('next')}>
                <SkipIcon />
              </button>
              {media?.volume !== null && media?.volume !== undefined && (
                <label className="np-volume">
                  <VolumeIcon />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={shownVolume}
                    aria-label={`${player.name} volume`}
                    onChange={(event) => {
                      const v = Number(event.target.value)
                      setVolume(v)
                      sendVolume(v)
                    }}
                    onPointerUp={() => setVolume(null)}
                    onBlur={() => setVolume(null)}
                  />
                  <span className="num">{shownVolume}</span>
                </label>
              )}
              {error && <IssueIcon label="Why that didn't work" message={error} />}
            </>
          ) : (
            showSignInHint && (
              <span className="text-faint">
                <a href="#/settings">Sign in under Settings</a> to control playback.
              </span>
            )
          )}
        </div>
      </div>

      <label className="np-player">
        <span className="light-label">Speaker</span>
        <select className="select" value={player.entityId} onChange={(event) => onSelect(event.target.value)}>
          {players.map((p) => (
            <option key={p.entityId} value={p.entityId}>
              {p.name}
              {p.model && players.filter((other) => other.name === p.name).length > 1 ? ` (${p.model})` : ''}
              {p.state === 'playing' ? ' · playing' : p.state === 'unavailable' ? ' · unavailable' : ''}
            </option>
          ))}
        </select>
      </label>
    </section>
  )
}

function Artwork({ player }: { player: HomeEntity }) {
  const key = player.media?.artworkKey
  const [failedKey, setFailedKey] = useState<string | null>(null)
  if (!key || failedKey === key) {
    return (
      <div className="np-art np-art-empty" aria-hidden="true">
        <NoteIcon />
      </div>
    )
  }
  return (
    <img
      className="np-art"
      src={`/api/home/entities/${encodeURIComponent(player.entityId)}/artwork?v=${key}`}
      alt=""
      onError={() => setFailedKey(key)}
    />
  )
}

// Home Assistant reports the position as of a moment; while playing, move it along
// with the clock instead of waiting for the next update.
function Progress({ player }: { player: HomeEntity }) {
  const media = player.media
  const [now, setNow] = useState(() => Date.now())
  const playing = player.state === 'playing'
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [playing])

  if (!media?.durationSeconds || media.positionSeconds === null) return null
  const since = playing && media.positionUpdatedAt ? (now - new Date(media.positionUpdatedAt).getTime()) / 1000 : 0
  const position = Math.min(media.durationSeconds, Math.max(0, media.positionSeconds + since))
  return (
    <div className="np-progress">
      <span className="num">{clock(position)}</span>
      <div className="meter">
        <i style={{ width: `${(position / media.durationSeconds) * 100}%` }} />
      </div>
      <span className="num">{clock(media.durationSeconds)}</span>
    </div>
  )
}

function clock(seconds: number): string {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function PlayIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3 1.5v11l9-5.5z" fill="currentColor" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="2.5" y="1.5" width="3.2" height="11" rx="0.8" fill="currentColor" />
      <rect x="8.3" y="1.5" width="3.2" height="11" rx="0.8" fill="currentColor" />
    </svg>
  )
}

function SkipIcon({ back = false }: { back?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={back ? { transform: 'scaleX(-1)' } : undefined}>
      <path d="M2 2v10l7-5z" fill="currentColor" />
      <rect x="10" y="2" width="2" height="10" rx="0.6" fill="currentColor" />
    </svg>
  )
}

function VolumeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M1.5 5h2.5l3.5-3v10L4 9H1.5z" fill="currentColor" />
      <path d="M9.5 4.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function NoteIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="6.5" cy="18" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="17.5" cy="16" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

export default NowPlaying
