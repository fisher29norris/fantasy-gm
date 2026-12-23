import { useEffect, useState } from 'react'
import { ago, FORMAT_LABEL } from './format.ts'
import { Button, Notice, OpenPlayer } from './parts.tsx'
import { Home } from './screens/Home.tsx'
import { LeagueScreen } from './screens/League.tsx'
import { More } from './screens/More.tsx'
import { Players } from './screens/Players.tsx'
import { SignIn } from './screens/SignIn.tsx'
import { TeamScreen } from './screens/Team.tsx'
import { Trades } from './screens/Trades.tsx'
import { PlayerSheet } from './PlayerSheet.tsx'
import { currentTab } from './nav.ts'
import { useApp, type AppState } from './useApp.ts'
import { useNumbers } from './useNumbers.ts'

const TABS = [
  { id: 'home', label: 'Home', icon: 'M3 9.5 10 4l7 5.5V17h-4.5v-4.5h-5V17H3z' },
  { id: 'team', label: 'My team', icon: 'M7 3 3 5.5l1.5 3L6 8v9h8V8l1.5.5 1.5-3L13 3a3 3 0 0 1-6 0z' },
  { id: 'trades', label: 'Trades', icon: 'M4 7h12m-3-3 3 3-3 3M16 13H4m3-3-3 3 3 3' },
  { id: 'league', label: 'League', icon: 'M4 17V9m6 8V4m6 13v-6' },
  { id: 'players', label: 'Players', icon: 'M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12zm4.5-1.5L17 17' },
  { id: 'more', label: 'More', icon: 'M4 6h12M4 10h12M4 14h12' },
] as const
type Tab = (typeof TABS)[number]['id']

const readTab = (): Tab => TABS.find((t) => t.id === currentTab())?.id ?? 'home'
const STALE_LEAGUE = 6 * 3_600_000
const STALE_NFL = 36 * 3_600_000

export function App() {
  const app = useApp()
  const numbers = useNumbers(app)
  const [tab, setTab] = useState<Tab>(readTab)
  const [playerId, setPlayerId] = useState<string | null>(null)
  useEffect(() => {
    const onHash = () => { setTab(readTab()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  if (!app.prefs.user) return <SignIn signIn={app.signIn} />

  return (
    <OpenPlayer value={setPlayerId}>
    <div className="min-h-[calc(100dvh-8rem)] pb-6 lg:pl-52">
      <Header app={app} />
      <main className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-3 px-4 pt-3">
        <Freshness app={app} />
        {tab === 'home' && <Home app={app} numbers={numbers} />}
        {tab === 'team' && <TeamScreen app={app} numbers={numbers} />}
        {tab === 'trades' && <Trades key={app.leagueId} app={app} numbers={numbers} />}
        {tab === 'league' && <LeagueScreen app={app} />}
        {tab === 'players' && <Players app={app} numbers={numbers} />}
        {tab === 'more' && <More app={app} />}
      </main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] lg:inset-y-0 lg:right-auto lg:w-52 lg:border-t-0 lg:border-r lg:pt-4">
        <ul className="grid grid-cols-6 lg:grid-cols-1 lg:gap-1 lg:px-3">
          {TABS.map((t) => (
            <li key={t.id}>
              <a href={`#/${t.id}`} aria-current={tab === t.id ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:text-sm ${tab === t.id ? 'text-accent lg:bg-raised' : 'text-dim'}`}>
                <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={t.icon} /></svg>
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {playerId && <PlayerSheet id={playerId} app={app} numbers={numbers} onClose={() => setPlayerId(null)} />}
    </div>
    </OpenPlayer>
  )
}

function Header({ app }: { app: AppState }) {
  const league = app.league.data
  const format = league && app.formatOf(league)
  const list = app.summaries.data ?? []
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-bg pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">League</span>
          <select value={app.leagueId ?? ''} onChange={(e) => app.selectLeague(e.target.value)} disabled={list.length === 0}
            className="h-11 w-full appearance-none truncate rounded-xl border border-line bg-card pr-9 pl-3 font-semibold text-ink">
            {list.length === 0 && <option value="">{app.summaries.loading ? 'Loading leagues' : 'No leagues'}</option>}
            {list.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <svg viewBox="0 0 20 20" className="pointer-events-none absolute top-3.5 right-3 size-4 text-dim" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 8 5 5 5-5" /></svg>
        </label>
        {format && (
          <span className={`shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-semibold ${format === 'redraft' ? 'bg-raised' : 'bg-accent text-on-accent'}`}>{FORMAT_LABEL[format]}</span>
        )}
        <button type="button" onClick={() => void app.refresh()} disabled={app.refreshing} aria-label="Refresh"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card">
          <svg viewBox="0 0 20 20" className={`size-5 ${app.refreshing ? 'spin' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v3.5h-3.5" /></svg>
        </button>
      </div>
    </header>
  )
}

/** Says when something on screen is old or failed to load. Silent when everything is current. */
function Freshness({ app }: { app: AppState }) {
  const retry = <Button quiet onClick={() => void app.refresh()} disabled={app.refreshing}>Retry</Button>
  const notes: string[] = []
  const { league, nfl, summaries } = app
  const failed = league.error ?? summaries.error
  if (failed) notes.push(league.savedAt ? `League data couldn't refresh. ${failed} Showing what was saved ${ago(league.savedAt)}.` : `League data couldn't load. ${failed}`)
  else if (league.savedAt && !league.loading && Date.now() - league.savedAt > STALE_LEAGUE) notes.push(`League data was saved ${ago(league.savedAt)}.`)
  const generated = nfl.data?.meta.generatedAt
  if (nfl.error && !generated) notes.push(`Player names and injuries couldn't load. ${nfl.error}`)
  else if (generated && Date.now() - Date.parse(generated) > STALE_NFL) notes.push(`Player and injury data is from ${ago(generated)}. The daily update may have failed.`)
  if (notes.length === 0) return null
  return <Notice action={retry}>{notes.map((n) => <p key={n}>{n}</p>)}</Notice>
}
