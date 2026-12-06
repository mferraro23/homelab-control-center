import { useState } from 'react'
import { type Settings } from '../settings'
import { type SportsTeamInfo, type TeamCodes as Codes, codeKey, leagueCodeKey, leagueLabel, slug, useTeams } from '../sports'

type Props = {
  leagues: string[]
  codes: Codes
  update: (changes: Partial<Settings>) => void
}

// The codes your streaming links use: one per followed league ({league}) and one per
// team ({away}/{home}). Each starts as ours/ESPN's; type your site's own over any
// that's wrong. Blank, or the same as the default, means "use the default".
function TeamCodes({ leagues, codes, update }: Props) {
  const teams = useTeams(leagues)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = (teams.data?.teams ?? []).filter(
    (t) =>
      !q ||
      t.displayName.toLowerCase().includes(q) ||
      t.abbreviation.toLowerCase().includes(q) ||
      (codes[codeKey(t.league, t.abbreviation)] ?? '').toLowerCase().includes(q),
  )
  const changed = Object.keys(codes).filter((k) =>
    leagues.some((l) => k.startsWith(`${l}:`) || k === leagueCodeKey(l)),
  ).length

  const setLeagueCode = (league: string, value: string) => {
    const next = { ...codes }
    const trimmed = value.trim()
    if (trimmed === '' || trimmed.toLowerCase() === league) delete next[leagueCodeKey(league)]
    else next[leagueCodeKey(league)] = trimmed
    update({ teamCodes: next })
  }

  const setCode = (team: SportsTeamInfo, value: string) => {
    const key = codeKey(team.league, team.abbreviation)
    const next = { ...codes }
    const trimmed = value.trim()
    if (trimmed === '' || trimmed.toLowerCase() === team.abbreviation.toLowerCase()) delete next[key]
    else next[key] = trimmed
    update({ teamCodes: next })
  }

  return (
    <section className="team-codes sports-setup-section" aria-labelledby="codes-heading">
      <h2 id="codes-heading" className="eyebrow">
        League and team codes
      </h2>
      <p className="hint">
        The codes in your streaming links: <code>{'{league}'}</code> for the league, <code>{'{away}'}</code> and{' '}
        <code>{'{home}'}</code> for the teams. Type your site&apos;s code over any that&apos;s wrong. Saved in this
        browser.
      </p>

      <div className="team-codes-bar">
        <input
          className="text-input"
          type="search"
          placeholder="Find a team"
          aria-label="Find a team"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {changed > 0 && (
          <>
            <span className="chip count num">{changed} changed</span>
            <button
              type="button"
              className="button-quiet"
              onClick={() =>
                update({
                  teamCodes: Object.fromEntries(
                    Object.entries(codes).filter(
                      ([k]) => !leagues.some((l) => k.startsWith(`${l}:`) || k === leagueCodeKey(l)),
                    ),
                  ),
                })
              }
            >
              Reset all
            </button>
          </>
        )}
      </div>

      {leagues.length === 0 && <p className="empty">Pick a league on the games list first.</p>}

      {leagues.length > 0 && !q && (
        <div className="team-codes-league">
          <h2 className="eyebrow">Leagues</h2>
          <ul className="team-code-list">
            {leagues.map((league) => {
              const own = codes[leagueCodeKey(league)]
              return (
                <li key={league} className={`team-code ${own ? 'is-changed' : ''}`}>
                  <span className="team-logo" />
                  <span className="team-code-name">{leagueLabel(league)}</span>
                  <span className="team-code-espn num" title="The dashboard's own code">
                    {league}
                  </span>
                  <input
                    className="text-input team-code-input"
                    aria-label={`Code for ${leagueLabel(league)}`}
                    placeholder={league}
                    value={own ?? ''}
                    onChange={(e) => setLeagueCode(league, e.target.value)}
                  />
                  {own ? (
                    <button
                      type="button"
                      className="button-quiet team-code-reset"
                      aria-label={`Use the default code for ${leagueLabel(league)}`}
                      onClick={() => setLeagueCode(league, '')}
                    >
                      Reset
                    </button>
                  ) : (
                    <span className="team-code-reset" />
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {teams.error && <p className="text-warn">Couldn&apos;t load teams ({teams.error}).</p>}
      {(teams.data?.failedLeagues.length ?? 0) > 0 && (
        <p className="text-warn">ESPN didn&apos;t answer for {teams.data?.failedLeagues.join(', ')}.</p>
      )}
      {leagues.length > 0 && teams.loading && !teams.data && <p className="empty">Loading teams…</p>}
      {teams.data && q && shown.length === 0 && <p className="empty">No team matches “{query}”.</p>}

      {leagues.map((league) => {
        const list = shown.filter((t) => t.league === league)
        if (list.length === 0) return null
        return (
          <div key={league} className="team-codes-league">
            <h2 className="eyebrow">{leagueLabel(league)}</h2>
            <ul className="team-code-list">
              {list.map((team) => {
                const own = codes[codeKey(team.league, team.abbreviation)]
                return (
                  <li key={team.abbreviation} className={`team-code ${own ? 'is-changed' : ''}`}>
                    {team.logo ? <img className="team-logo" src={team.logo} alt="" loading="lazy" /> : <span className="team-logo" />}
                    <span className="team-code-name">{team.displayName}</span>
                    <span className="team-code-espn num" title="ESPN's abbreviation">
                      {team.abbreviation}
                    </span>
                    <input
                      className="text-input team-code-input"
                      aria-label={`Code for ${team.displayName}`}
                      placeholder={slug(team.abbreviation)}
                      value={own ?? ''}
                      onChange={(e) => setCode(team, e.target.value)}
                    />
                    {own ? (
                      <button
                        type="button"
                        className="button-quiet team-code-reset"
                        aria-label={`Use ESPN's code for ${team.displayName}`}
                        onClick={() => setCode(team, '')}
                      >
                        Reset
                      </button>
                    ) : (
                      <span className="team-code-reset" />
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}

export default TeamCodes
