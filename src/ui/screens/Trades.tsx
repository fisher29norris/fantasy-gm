import { useMemo, useState } from 'react'
import { tradeWindow } from '../../core/trade/context.ts'
import { isValid, type Transfer } from '../../core/trade/evaluate.ts'
import { buyLow } from '../../core/trade/tags.ts'
import { ago, STANCE_LABEL } from '../format.ts'
import { useView } from '../nav.ts'
import { Card, ClaimLine, Heading, Notice, Segments } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import type { NumbersState } from '../useNumbers.ts'
import type { TermId } from '../glossary.ts'
import { Loading } from './Loading.tsx'
import { Calculator } from './trades/Calculator.tsx'
import { Finder } from './trades/Finder.tsx'
import { AssetRow } from './trades/parts.tsx'
import { Teams } from './trades/Teams.tsx'

const VIEWS = [['find', 'Ideas'], ['calculator', 'Calculator'], ['buy', 'Buy low'], ['teams', 'Teams']] as const

const INTRO: Record<(typeof VIEWS)[number][0], { title: string; text: string; help: TermId[] }> = {
  find: { title: 'Trade ideas', text: 'Trades that help you and give the other manager a reason to agree.', help: ['tradeValue', 'offerLevels', 'lineupChange', 'sayYes', 'confidence'] },
  calculator: { title: 'Trade calculator', text: 'Add players and picks to either side to see if you should do it.', help: ['verdict', 'tradeValue', 'lineupChange', 'confidence', 'claims'] },
  buy: { title: 'Buy low', text: 'Players on other teams the app thinks are worth at least 20% more than they cost.', help: ['tradeValue', 'appView', 'claims'] },
  teams: { title: 'Team strengths', text: 'Who is strong and weak where, so you know what each manager needs. Best lineup first.', help: ['strength', 'outlook', 'tradeValue', 'projection'] },
}

export function Trades({ app, numbers }: { app: AppState; numbers: NumbersState }) {
  const [view, setView] = useView('trades', VIEWS)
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
      <Heading title={INTRO[view].title} help={INTRO[view].help}>{INTRO[view].text}</Heading>
      {open && !open.open && <Notice>{open.reason} {open.reopens ? "You can't make these trades yet, so use them to plan for the offseason. Values will change by then." : "These trades can't be made this season."}</Notice>}
      {!trade ? <Card><p className="text-dim">{numbers.marketError && !numbers.market ? `Trade values couldn't load. ${numbers.marketError}` : 'Loading values and projections.'}</p></Card> : (
        <>
          {trade.stanceIsGuess && <Notice action={<a href="#/more" className="inline-flex min-h-11 shrink-0 items-center font-semibold underline">Set it</a>}>You haven't set a goal, so the app assumed: {STANCE_LABEL[trade.stance].toLowerCase()}.</Notice>}
          {view === 'find' && <Finder ctx={trade} onOpen={(t) => { setTransfers(t); setView('calculator') }} />}
          {view === 'calculator' && <Calculator ctx={trade} transfers={transfers} setTransfers={setTransfers} source={`${numbers.market?.second ? 'FantasyCalc and Dynasty Dealer' : 'FantasyCalc'}, ${ago(numbers.marketSavedAt)}`} />}
          {view === 'teams' && <Teams ctx={trade} />}
          {view === 'buy' && (
            <Card>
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
