import { useState } from 'react'
import { type Settings } from '../settings'
import Row from './SettingRow'

// Where the Music page finds Music Assistant's own app. https://music.lan is the
// route in cluster/music-assistant/; change it if you serve it elsewhere.
export default function MusicSettings({ url, update }: { url: string; update: (changes: Partial<Settings>) => void }) {
  const [draft, setDraft] = useState(url)
  const valid = /^https?:\/\/\S+$/.test(draft)
  return (
    <section className="settings-section">
      <h2 className="eyebrow">Music</h2>
      <Row
        title="Music Assistant address"
        description={
          <>
            Shown under the now-playing bar on this page. Saved in this browser. Use https: a plain http address won&apos;t load inside
            the HTTPS dashboard.{!valid && <span className="text-warn"> Enter an address starting with https://.</span>}
          </>
        }
        control={(labelId) => (
          <input
            className="text-input"
            aria-labelledby={labelId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => (valid ? update({ musicAssistantUrl: draft.trim() }) : setDraft(url))}
          />
        )}
      />
    </section>
  )
}
