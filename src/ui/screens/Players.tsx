import { useDeferredValue, useMemo, useState } from 'react'
import { freeAgents, usablePositions } from '../../core/players.ts'
import { ago, compact, pts } from '../format.ts'
import { Amount, Button, Card, Heading, PlayerRow, Segments } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import type { NumbersState } from '../useNumbers.ts'
import { Loading } from './Loading.tsx'

const PAGE = 40

type Sort = 'week' | 'value' | 'adds'

export function Players({ app, numbers }: { app: AppState; numbers: NumbersState }) {
  const [chosen, setSort] = useState<Sort | null>(null)
  const [text, setText] = useState('')
  const [position, setPosition] = useState<string | undefined>()
  const [shown, setShown] = useState(PAGE)
  const query = useDeferredValue(text)
  const league = app.league.data
  const trending = app.trending.data ?? undefined
  const usable = useMemo(() => (league ? [...usablePositions(league)] : []), [league])
  // A position picked in one league may not exist in the next.
  const active = position && usable.includes(position) ? position : undefined
  const all = numbers.league
  const longTerm = numbers.format !== 'redraft'
  const sort: Sort = chosen === 'week' && !all?.inSeason ? 'value' : (chosen ?? (all ? (all.inSeason ? 'week' : 'value') : 'adds'))
  const results = useMemo(() => {
    if (!league) return []
    const list = freeAgents(league, app.players, { position: active, text: query, trending })
    if (sort === 'adds' || !all) return list
    const key = (id: string) => {
      const n = all.players.get(id)
      return n ? (sort === 'week' ? n.week.points : longTerm ? n.longTerm ?? 0 : n.now) : -1
    }
    return list.sort((a, b) => key(b.id) - key(a.id))
  }, [league, app.players, active, query, trending, all, sort, longTerm])
  const sorts: [Sort, string][] = [...(all?.inSeason ? [['week', 'This week'] as [Sort, string]] : []), ...(all ? [['value', longTerm ? 'Long term' : 'Rest of season'] as [Sort, string]] : []), ['adds', 'Most added']]
  if (!league) return <Loading app={app} />
  if (!app.nfl.data) return app.nfl.loading ? <Card><p className="text-dim">Loading players.</p></Card> : null
  const reset = (change: () => void) => { change(); setShown(PAGE) }
  return (
    <>
      <Heading title="Free agents" help={['projection', 'extraPoints', 'adds']}>Players no one in your league owns.</Heading>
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
        <Segments label="Sort by" options={sorts} value={sort} onChange={(s) => reset(() => setSort(s))} />
        <p className="text-sm text-dim">
          {sort === 'week' ? 'The number is projected points this week. ' : sort === 'value' ? (longTerm ? 'The number is extra points over an easy-to-get backup, across the next four seasons. ' : 'The number is extra points over an easy-to-get backup, through the fantasy playoffs. ') : trending ? `Most added across Sleeper in 24 hours first, as of ${ago(app.trending.savedAt)}. ` : 'Add counts are unavailable, so this uses Sleeper\'s search order. '}
          Add and drop advice isn't built yet. Search to include players without a team.
        </p>
      </div>
      <Card title={`${results.length.toLocaleString('en-US')} available`}>
        {results.length === 0 ? <p className="text-dim">No free agents match.</p> : (
          <ul>{results.slice(0, shown).map((p) => {
            const adds = trending?.get(p.id)
            const n = all?.players.get(p.id)
            if (sort !== 'adds' && n) return <PlayerRow key={p.id} id={p.id} player={p} right={sort === 'week' ? <Amount value={pts(n.week.points)} unit="points" /> : <Amount value={String(Math.round(longTerm ? n.longTerm ?? 0 : n.now))} unit="extra pts" />} />
            return <PlayerRow key={p.id} id={p.id} player={p} right={adds ? <Amount value={compact(adds)} unit="adds" /> : undefined} />
          })}</ul>
        )}
        {results.length > shown && <div className="mt-3 grid"><Button quiet onClick={() => setShown(shown + PAGE)}>Show more</Button></div>}
      </Card>
    </>
  )
}
