import { type Settings } from '../settings'
import { LINK_TOKENS, type StreamSite, type TeamCodes, gameLink, newSite, sampleGame, sampleSoccerGame } from '../sports'

// The streaming sites a game can be opened on (Sports → Setup; was in Settings). Each game's link
// is the base address plus the path, with {tokens} filled in from the game; the
// preview shows what a Knicks at Suns game tonight would link to.
function StreamSites({
  sites,
  codes,
  update,
}: {
  sites: StreamSite[]
  codes: TeamCodes
  update: (changes: Partial<Settings>) => void
}) {
  const sample = sampleGame()
  const soccer = sampleSoccerGame()
  const change = (id: string, changes: Partial<StreamSite>) =>
    update({ streamSites: sites.map((site) => (site.id === id ? { ...site, ...changes } : site)) })

  return (
    <section className="sports-setup-section" aria-labelledby="stream-sites-heading">
      <h2 id="stream-sites-heading" className="eyebrow">
        Streaming sites
      </h2>
      <p className="hint">
        Where Watch takes you. Name a site after the service ESPN lists (Peacock, ESPN+, Prime Video) and
        it&apos;s marked “Airing here” on that service&apos;s games. In the path, these fill in from the game:
      </p>
      <ul className="token-list">
        {LINK_TOKENS.map(({ token, example }) => (
          <li key={token}>
            <code>{token}</code> → {example}
          </li>
        ))}
        <li>A league or team code wrong for your sites? Fix it under League and team codes below.</li>
        <li>
          Add <code>:3</code> to keep the first 3 letters: <code>{'{awayCity:3}-{homeName:3}'}</code> → new-sun
        </li>
      </ul>

      {sites.length > 0 && (
        <ul className="site-list">
          {sites.map((site) => {
            const preview = gameLink(site, sample, codes)
            const soccerPreview = gameLink(site, soccer, codes)
            return (
              <li key={site.id} className="site-item">
                <input
                  className="text-input"
                  aria-label="Site name"
                  placeholder="Name"
                  value={site.name}
                  onChange={(event) => change(site.id, { name: event.target.value })}
                />
                <input
                  className="text-input"
                  aria-label={`${site.name || 'Site'} base address`}
                  placeholder="https://example.tv/watch"
                  inputMode="url"
                  value={site.baseUrl}
                  onChange={(event) => change(site.id, { baseUrl: event.target.value })}
                />
                <input
                  className="text-input"
                  aria-label={`${site.name || 'Site'} path`}
                  placeholder="{date}/{away}-{home}"
                  value={site.path}
                  onChange={(event) => change(site.id, { path: event.target.value })}
                />
                <button
                  type="button"
                  className="button-quiet site-remove"
                  aria-label={`Remove ${site.name || 'this site'}`}
                  onClick={() => update({ streamSites: sites.filter((s) => s.id !== site.id) })}
                >
                  Remove
                </button>
                <code className="site-preview">
                  {preview ? `Knicks @ Suns → ${preview}` : 'Enter a base address starting with https://'}
                </code>
                {soccerPreview && <code className="site-preview">Everton vs Fulham → {soccerPreview}</code>}
              </li>
            )
          })}
        </ul>
      )}
      <button type="button" className="button-quiet" onClick={() => update({ streamSites: [...sites, newSite()] })}>
        Add a streaming site
      </button>
    </section>
  )
}

export default StreamSites
