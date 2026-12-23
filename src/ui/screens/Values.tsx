import { tagAssets, type TaggedAsset } from '../../core/trade/tags.ts'
import type { PlayerNumbers } from '../../core/numbers.ts'
import { TRAINED_ON } from '../../core/value/dynasty.ts'
import { ago, STANCE_LABEL } from '../format.ts'
import { useMemo } from 'react'
import { Card, ClaimLine, Fold, Notice, PlayerRow } from '../parts.tsx'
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

export function Values({ numbers }: { numbers: NumbersState }) {
  const tags = useMemo(() => (numbers.trade ? tagAssets(numbers.trade) : []), [numbers.trade])
  const { league: all, me, market, format, stance } = numbers
  if (!all || !me) return <Card><p className="text-dim">Loading values.</p></Card>
  const mine = me.players.flatMap((id) => all.players.get(id) ?? []).sort((a, b) => (b.market ?? -1) - (a.market ?? -1) || b.now - a.now)
  const tagOf = new Map(tags.map((t) => [t.asset.key, t]))
  const picks = tags.filter((t) => t.asset.kind === 'pick')
  const longTerm = format !== 'redraft'
  return (
    <>
      {!market && <Notice>Trade values {numbers.marketError ? `couldn't load. ${numbers.marketError}` : 'are loading.'}</Notice>}
      {longTerm && !stance && <Notice>Set your stance under More. It changes how much this season counts.</Notice>}
      <Moves title="Sell high" list={tags.filter((t) => t.tag === 'Sell high')} />
      <Moves title="Shop" list={tags.filter((t) => t.tag === 'Shop')} />
      <Card title="Trade value" aside={numbers.marketSavedAt ? ago(numbers.marketSavedAt) : undefined}>
        <p className="mb-1 text-sm text-dim">The bold number is the market. Below it is the app's own value on the same scale.</p>
        <ul>
          {mine.map((n) => {
            const gap = gapText(n)
            const label = tagOf.get(n.player.id)
            const worth = longTerm && n.longTerm !== null ? `Now ${whole(n.now)} · Long term ${whole(n.longTerm)}` : `${whole(n.now)} rest of season`
            return (
              <PlayerRow key={n.player.id} id={n.player.id} player={n.player}
                tag={label ? `${label.tag}, ${label.direction.toLowerCase()} · ${worth}` : worth}
                right={<><b>{n.market === null ? 'Not listed' : whole(n.market)}</b>{gap && <div className={gap.tone}>{gap.text}</div>}</>} />
            )
          })}
        </ul>
      </Card>
      {picks.length > 0 && (
        <Card title="Picks" aside="Market only">
          <ul>
            {picks.map(({ asset }) => (
              <li key={asset.key} className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1.5 last:border-0">
                <span className="min-w-0"><b className="font-medium">{asset.name}</b><span className="block truncate text-sm text-dim">{asset.detail}</span></span>
                <b className="tabular-nums">{whole(asset.market!)}</b>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-dim">Early, mid or late is a guess from the current standings. Later years use the average for the round.</p>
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

function Moves({ title, list }: { title: string; list: TaggedAsset[] }) {
  if (list.length === 0) return null
  return (
    <Fold title={title} aside={list.length}>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {list.map((t) => (
          <li key={t.asset.key}>
            <p className="font-semibold">{t.asset.name} <span className="text-sm font-normal text-dim">{whole(t.asset.market!)}, {t.direction.toLowerCase()}</span></p>
            <ul className="mt-1.5 grid gap-1.5 text-sm">{t.why.map((c) => <ClaimLine key={c.text} claim={c} />)}</ul>
          </li>
        ))}
      </ul>
    </Fold>
  )
}
