import { useMemo, useState } from 'react'
import { tradeWindow } from '../../core/trade/context.ts'
import { isValid, type Transfer } from '../../core/trade/evaluate.ts'
import { buyLow } from '../../core/trade/tags.ts'
import { ago } from '../format.ts'
import { Card, ClaimLine, Notice, Segments } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import type { NumbersState } from '../useNumbers.ts'
import { Loading } from './Loading.tsx'
import { Calculator } from './trades/Calculator.tsx'
import { Finder } from './trades/Finder.tsx'
import { AssetRow } from './trades/parts.tsx'
import { Teams } from './trades/Teams.tsx'

const VIEWS = [['find', 'Find'], ['calculator', 'Calculator'], ['buy', 'Buy low'], ['teams', 'Teams']] as const

export function Trades({ app, numbers }: { app: AppState; numbers: NumbersState }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('find')
  const [chosen, setTransfers] = useState<Transfer[]>([])
  const { trade } = numbers
  // A refresh can move a player off the roster this trade took them from.
  const transfers = useMemo(() => (trade ? chosen.filter((t) => isValid(trade, [t])) : chosen), [trade, chosen])
  const bargains = useMemo(() => (trade ? buyLow(trade) : []), [trade])
  const league = app.league.data
  if (!league) return <Loading app={app} />
  const format = app.formatOf(league)
  const open = format ? tradeWindow(league, format) : null
  return (
    <>
      <Segments label="View" options={VIEWS} value={view} onChange={setView} />
      {open && !open.open && <Notice>{open.reason} {open.reopens ? "You can't make these trades yet, so use them to plan for the offseason. Values will change by then." : "These trades can't be made this season."}</Notice>}
      {!trade ? <Card><p className="text-dim">{numbers.marketError && !numbers.market ? `Trade values couldn't load. ${numbers.marketError}` : 'Loading values and projections.'}</p></Card> : (
        <>
          {trade.stanceIsGuess && <Notice action={<a href="#/more" className="inline-flex min-h-11 shrink-0 items-center font-semibold underline">Set it</a>}>No stance set, so the app assumed {trade.stance}.</Notice>}
          {view === 'find' && <Finder ctx={trade} onOpen={(t) => { setTransfers(t); setView('calculator'); window.scrollTo(0, 0) }} />}
          {view === 'calculator' && <Calculator ctx={trade} transfers={transfers} setTransfers={setTransfers} source={`${numbers.market?.second ? 'FantasyCalc and Dynasty Dealer' : 'FantasyCalc'}, ${ago(numbers.marketSavedAt)}`} />}
          {view === 'teams' && <Teams ctx={trade} />}
          {view === 'buy' && (
            <Card title="Buy-low targets">
              <p className="mb-2 text-sm text-dim">Players on other rosters the app rates at least 20% above their market price.</p>
              {bargains.length === 0 ? <p>Nobody qualifies right now.</p> : (
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
                  {bargains.map((b) => (
                    <li key={b.asset.key}>
                      <AssetRow asset={b.asset} note={trade.teams.find((t) => t.rosterId === b.rosterId)!.name} />
                      <ul className="mt-1.5 grid gap-1.5 text-sm">{b.why.map((c) => <ClaimLine key={c.text} claim={c} />)}</ul>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
    </>
  )
}
