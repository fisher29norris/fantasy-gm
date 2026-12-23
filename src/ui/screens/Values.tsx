import { futurePicks } from '../../core/picks.ts'
import type { PlayerNumbers } from '../../core/numbers.ts'
import type { League } from '../../core/types.ts'
import { TRAINED_ON } from '../../core/value/dynasty.ts'
import { ago, ordinal, STANCE_LABEL, teamLabel, teamOf } from '../format.ts'
import { Card, Fold, Notice, PlayerRow } from '../parts.tsx'
import type { NumbersState } from '../useNumbers.ts'

const whole = (n: number) => Math.round(n).toLocaleString('en-US')

/** The app's view next to the market's. Small gaps aren't worth calling out. */
export function gapText(n: PlayerNumbers): { text: string; tone: string } | null {
  if (n.market === null) return null
  if (n.appIndex === null) return { text: 'App: replacement level', tone: 'text-dim' }
  const gap = n.appIndex / n.market - 1
  if (Math.abs(gap) < 0.15) return { text: 'App agrees', tone: 'text-dim' }
  return { text: `App ${whole(n.appIndex)}`, tone: gap > 0 ? 'text-accent' : 'text-warn' }
}

export function Values({ league, numbers }: { league: League; numbers: NumbersState }) {
  const { league: all, me, market, format, stance } = numbers
  if (!all || !me) return <Card><p className="text-dim">Loading values.</p></Card>
  const mine = me.players.flatMap((id) => all.players.get(id) ?? []).sort((a, b) => (b.market ?? -1) - (a.market ?? -1) || b.now - a.now)
  const picks = futurePicks(league, format === 'dynasty')?.get(me.rosterId) ?? []
  const longTerm = format !== 'redraft'
  return (
    <>
      {!market && <Notice>Trade values {numbers.marketError ? `couldn't load. ${numbers.marketError}` : 'are loading.'}</Notice>}
      {longTerm && !stance && <Notice>Set your stance under More. It changes how much this season counts.</Notice>}
      <Card title="Trade value" aside={numbers.marketSavedAt ? ago(numbers.marketSavedAt) : undefined}>
        <p className="mb-1 text-sm text-dim">The bold number is the market. Below it is the app's own value on the same scale.</p>
        <ul>
          {mine.map((n) => {
            const gap = gapText(n)
            return (
              <PlayerRow key={n.player.id} id={n.player.id} player={n.player}
                tag={longTerm && n.longTerm !== null ? `Now ${whole(n.now)} · Long term ${whole(n.longTerm)}` : `${whole(n.now)} rest of season`}
                right={<><b>{n.market === null ? 'Not listed' : whole(n.market)}</b>{gap && <div className={gap.tone}>{gap.text}</div>}</>} />
            )
          })}
        </ul>
      </Card>
      {picks.length > 0 && market && (
        <Card title="Picks" aside="Market only">
          <ul>
            {picks.map((p) => {
              const from = teamOf(league, p.originalRosterId)
              const value = market.values[`${p.season}-${p.round}`]
              return (
                <li key={`${p.season}-${p.round}-${p.originalRosterId}`} className="flex min-h-11 items-center justify-between gap-3 border-b border-line last:border-0">
                  <span className="min-w-0 truncate">{p.season} {ordinal(p.round)}{from && p.originalRosterId !== me.rosterId && <span className="text-dim"> from {teamLabel(from)}</span>}</span>
                  <b className="tabular-nums">{value === undefined ? 'Not listed' : whole(value)}</b>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-sm text-dim">Average value for the round. Where each pick will fall isn't predicted yet.</p>
        </Card>
      )}
      <Fold title="How this works">
        <div className="grid gap-2 text-sm">
          <p><b>Now</b> is projected points above a replacement starter through week {all.finalWeek}. Fantasy playoff weeks count 1.5 times.</p>
          {longTerm && <p><b>Long term</b> is expected points above replacement over the next four seasons. It uses two seasons of production, age, experience and draft position, with weights learned from {TRAINED_ON} careers. Your stance{stance ? ` (${STANCE_LABEL[stance].toLowerCase()})` : ''} sets how much later years count.</p>}
          {!longTerm && <p>Future seasons count for nothing in redraft.</p>}
          {longTerm && <p>Contracts and team changes are shown on each player but don't move the app's number yet.</p>}
          <p>Market values come from real trades on <a className="font-semibold text-accent" href="https://fantasycalc.com">FantasyCalc.com</a>{market?.second && <>, averaged with <a className="font-semibold text-accent" href="https://www.dynastydealer.com">Dynasty Dealer</a></>}{numbers.marketNote ? `. For this league the app ${numbers.marketNote}` : ''}.</p>
        </div>
      </Fold>
    </>
  )
}
