import { useDeferredValue, useMemo, useState } from 'react'
import { freeAgents, usablePositions } from '../../core/players.ts'
import { ago, compact } from '../format.ts'
import { Button, Card, PlayerRow } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import { Loading } from './Loading.tsx'

const PAGE = 40

export function Players({ app }: { app: AppState }) {
  const [text, setText] = useState('')
  const [position, setPosition] = useState<string | undefined>()
  const [shown, setShown] = useState(PAGE)
  const query = useDeferredValue(text)
  const league = app.league.data
  const trending = app.trending.data ?? undefined
  const usable = useMemo(() => (league ? [...usablePositions(league)] : []), [league])
  // A position picked in one league may not exist in the next.
  const active = position && usable.includes(position) ? position : undefined
  const results = useMemo(
    () => (league ? freeAgents(league, app.players, { position: active, text: query, trending }) : []),
    [league, app.players, active, query, trending],
  )
  if (!league) return <Loading app={app} />
  if (!app.nfl.data) return app.nfl.loading ? <Card><p className="text-dim">Loading players.</p></Card> : null
  const reset = (change: () => void) => { change(); setShown(PAGE) }
  return (
    <>
      <div className="grid gap-2">
        <label>
          <span className="sr-only">Search free agents</span>
          <input type="search" value={text} onChange={(e) => reset(() => setText(e.target.value))} placeholder="Search free agents" autoCorrect="off" spellCheck={false}
            className="h-12 w-full rounded-xl border border-line bg-card px-3" />
        </label>
        <div className="flex gap-2" role="group" aria-label="Position">
          {[undefined, ...usable].map((p) => (
            <button key={p ?? 'all'} type="button" aria-pressed={active === p} onClick={() => reset(() => setPosition(p))}
              className={`min-h-11 min-w-11 flex-1 rounded-xl px-2 text-sm font-semibold ${active === p ? 'bg-accent text-on-accent' : 'border border-line bg-card'}`}>{p ?? 'All'}</button>
          ))}
        </div>
        <p className="text-sm text-dim">
          {trending ? `Most added across Sleeper in 24 hours first, as of ${ago(app.trending.savedAt)}. ` : 'Add counts are unavailable, so this uses Sleeper\'s search order. '}
          This is not a recommendation. Search to include players without a team.
        </p>
      </div>
      <Card title={`${results.length.toLocaleString('en-US')} available`}>
        {results.length === 0 ? <p className="text-dim">No free agents match.</p> : (
          <ul>{results.slice(0, shown).map((p) => {
            const adds = trending?.get(p.id)
            return <PlayerRow key={p.id} id={p.id} player={p} right={adds ? <><b>{compact(adds)}</b><br /><span className="text-dim">adds</span></> : undefined} />
          })}</ul>
        )}
        {results.length > shown && <div className="mt-3 grid"><Button quiet onClick={() => setShown(shown + PAGE)}>Show more</Button></div>}
      </Card>
    </>
  )
}
