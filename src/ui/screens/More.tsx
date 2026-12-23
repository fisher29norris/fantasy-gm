import { unmatched } from '../../core/players.ts'
import type { Format, League, Stance } from '../../core/types.ts'
import { ago, FORMAT_LABEL, STANCE_LABEL } from '../format.ts'
import { GUIDE } from '../glossary.ts'
import { useView } from '../nav.ts'
import { Button, Card, Fold, LinkRow, Meanings, Notice } from '../parts.tsx'
import { EMPTY } from '../../data/load.ts'
import type { AppState } from '../useApp.ts'

const VIEWS = [['main', 'More'], ['guide', 'Guide']] as const

export function More({ app }: { app: AppState }) {
  const league = app.league.data
  const [view] = useView('more', VIEWS)
  if (view === 'guide') return <Guide />
  return (
    <>
      <Card><ul><LinkRow href="#/more/guide" title="What the numbers mean" detail="Every number and label in plain words" /></ul></Card>
      {league && <LeagueChoices app={app} league={league} />}
      <Sources app={app} />
      <Unmatched app={app} />
      <Card title="Account">
        <p className="mb-3 text-dim">Sleeper user {app.prefs.user?.name}. Your username and league data are saved only on this device.</p>
        <Button quiet onClick={() => void app.signOut()}>Switch user</Button>
      </Card>
      <p className="text-sm text-dim">Add this app to your home screen from your browser's share menu.</p>
    </>
  )
}

function Guide() {
  return (
    <>
      <a href="#/more" className="inline-flex min-h-11 items-center font-semibold text-accent">Back to More</a>
      <h1 className="text-xl font-bold">What the numbers mean</h1>
      {GUIDE.map((g) => <Card key={g.title} title={g.title}><Meanings terms={g.terms} /></Card>)}
    </>
  )
}

function LeagueChoices({ app, league }: { app: AppState; league: League }) {
  const prefs = app.prefs.leagues[league.id] ?? {}
  const detected = league.settings.detectedFormat
  const field = 'h-12 w-full rounded-xl border border-line bg-bg px-3 text-ink'
  return (
    <Card title={league.name}>
      <div className="grid gap-3">
        <label className="grid gap-1.5 text-sm font-medium">
          Format
          <select className={field} value={prefs.format ?? ''} onChange={(e) => app.setLeaguePrefs(league.id, { format: (e.target.value || undefined) as Format | undefined })}>
            <option value="">{detected ? `${FORMAT_LABEL[detected]} (detected)` : 'Not detected, choose one'}</option>
            {Object.entries(FORMAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          My goal this season
          <select className={field} value={prefs.stance ?? ''} onChange={(e) => app.setLeaguePrefs(league.id, { stance: (e.target.value || undefined) as Stance | undefined })}>
            <option value="">Not set</option>
            {Object.entries(STANCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
    </Card>
  )
}

function Sources({ app }: { app: AppState }) {
  const { nfl, league, trending } = app
  const live = [
    { name: 'Sleeper league', detail: 'Rosters, settings, matchup, picks', state: league },
    { name: 'Sleeper projections', detail: `Week ${league.data?.week ?? ''}, supplied by RotoWire`, state: (league.data && app.projections[league.data.week]) || EMPTY },
    ...Object.entries(app.fantasyCalc).slice(0, 1).map(([, state]) => ({ name: 'FantasyCalc', detail: 'Trade values from real trades', state })),
    ...(app.dynastyDealer.data || app.dynastyDealer.error ? [{ name: 'Dynasty Dealer', detail: 'Superflex dynasty trade values', state: app.dynastyDealer }] : []),
    { name: 'Sleeper adds', detail: 'Most added in 24 hours', state: trending },
  ]
  return (
    <Fold title="Data sources" aside="When each last updated">
      <ul className="grid gap-3">
        {live.map((s) => (
          <li key={s.name}><SourceLine name={s.name} time={s.state.savedAt ? ago(s.state.savedAt) : 'Not loaded'} detail={s.detail} />
            {s.state.error && <p className="text-sm text-bad">Last refresh failed. {s.state.error}</p>}</li>
        ))}
        {nfl.data?.meta.sources.map((s) => (
          <li key={s.name}><SourceLine name={s.name} url={s.url} time={s.updatedAt ? ago(s.updatedAt) : 'No time given'} detail={s.detail} /></li>
        ))}
        {nfl.error && <li className="text-sm text-bad">Player data refresh failed. {nfl.error}</li>}
      </ul>
    </Fold>
  )
}

const SourceLine = ({ name, url, time, detail }: { name: string; url?: string; time: string; detail: string }) => (
  <>
    <div className="flex justify-between gap-3">
      {url ? <a href={url} target="_blank" rel="noreferrer" className="-my-2.5 py-2.5 font-medium text-accent">{name}</a> : <span className="font-medium">{name}</span>}
      <span className="shrink-0 text-sm text-dim">{time}</span>
    </div>
    <p className="text-sm text-dim">{detail}</p>
  </>
)

function Unmatched({ app }: { app: AppState }) {
  if (!app.nfl.data) return null
  const summaries = app.summaries.data ?? []
  const loaded = summaries.flatMap((s) => app.leagues[s.id]?.data ?? [])
  const missing = unmatched(loaded, app.players)
  const { players } = app.nfl.data.meta
  return (
    <Fold title="Unmatched players" aside={missing.length}>
      {loaded.length < summaries.length && <div className="mb-3"><Notice>Checked {loaded.length} of {summaries.length} leagues. The rest haven't loaded.</Notice></div>}
      {missing.length === 0 ? <p className="text-dim">Every rostered player in your leagues is matched.</p> : (
        <ul className="grid gap-2">{missing.map((m) => (
          <li key={m.id}>
            <span className="font-medium">{m.player?.name ?? `Sleeper player ${m.id}`}</span>
            <p className="text-sm text-dim">{m.reason === 'no-stats-id' ? 'No verified link to NFL stats, so stats can\'t be shown for this player.' : 'Not in today\'s player file.'}</p>
          </li>
        ))}</ul>
      )}
      <p className="mt-3 text-sm text-dim">
        Across all active Sleeper players, {players.withStatsId.toLocaleString('en-US')} of {players.total.toLocaleString('en-US')} are matched. Many of the rest are not on an NFL roster.
        {players.conflicts.length > 0 && ` Sources disagree on ${players.conflicts.length}: ${players.conflicts.map((c) => c.name).join(', ')}.`}
      </p>
    </Fold>
  )
}
