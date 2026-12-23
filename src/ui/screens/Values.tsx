import { tagAssets, type TaggedAsset } from '../../core/trade/tags.ts'
import { priceOpinion } from '../../core/ranks.ts'
import { TRAINED_ON } from '../../core/value/dynasty.ts'
import { ago, OPINION, STANCE_LABEL } from '../format.ts'
import { useMemo } from 'react'
import { Amount, Card, ClaimLine, Fold, Heading, Notice, PlayerRow, TagChip } from '../parts.tsx'
import type { NumbersState } from '../useNumbers.ts'

const whole = (n: number) => Math.round(n).toLocaleString('en-US')

const TONE = { more: 'text-accent', less: 'text-warn', same: 'text-dim', backup: 'text-dim' } as const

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
      <Heading title="What your team is worth" help={['tradeValue', 'positionRank', 'appView', 'tags', 'direction']}>
        The number is what other managers pay in real trades. Higher is better. Tap a player for more.
      </Heading>
      {!market && <Notice>Trade values {numbers.marketError ? `couldn't load. ${numbers.marketError}` : 'are loading.'}</Notice>}
      {longTerm && !stance && <Notice action={<a href="#/more" className="inline-flex min-h-11 shrink-0 items-center font-semibold underline">Set it</a>}>Tell the app if you're contending or rebuilding.</Notice>}
      <Moves title="Sell high" note="Others pay more than the app thinks these are worth." list={tags.filter((t) => t.tag === 'Sell high')} />
      <Moves title="Shop" note="You can spare these, so see what you can get." list={tags.filter((t) => t.tag === 'Shop')} />
      <Card title="All players" aside={numbers.marketSavedAt ? ago(numbers.marketSavedAt) : undefined}>
        <ul>
          {mine.map((n) => {
            const label = tagOf.get(n.player.id)
            const opinion = priceOpinion(n)
            const place = numbers.ranks?.position.get(n.player.id)
            return (
              <PlayerRow key={n.player.id} id={n.player.id} player={n.player}
                tag={<span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                  {label && <TagChip tag={label.tag} />}
                  {opinion && <span className={TONE[opinion]}>App: {OPINION[opinion].toLowerCase()}</span>}
                </span>}
                right={n.market === null ? <span className="text-dim">Not listed</span> : <Amount value={whole(n.market)} unit={place ? `${n.player.positions[0]}${place}` : 'unranked'} />} />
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
          <p>The app's own value comes from extra points: how much more a player should score than an easy-to-get backup at the same position.</p>
          {longTerm ? <p>It looks at the next four seasons, using two seasons of production, age, experience and draft position, with weights learned from {TRAINED_ON} careers. Your goal{stance ? ` (${STANCE_LABEL[stance].toLowerCase()})` : ''} sets how much later years count.</p>
            : <p>It covers this season through week {all.finalWeek}, and fantasy playoff weeks count 1.5 times. Future seasons count for nothing in redraft.</p>}
          {longTerm && <p>Contracts and team changes are shown on each player but don't move the app's number yet.</p>}
          <p>Market values come from real trades on <a className="font-semibold text-accent" href="https://fantasycalc.com">FantasyCalc.com</a>{market?.second && <>, averaged with <a className="font-semibold text-accent" href="https://www.dynastydealer.com">Dynasty Dealer</a></>}{numbers.marketNote ? `. For this league the app ${numbers.marketNote}` : ''}.</p>
        </div>
      </Fold>
    </>
  )
}

function Moves({ title, note, list }: { title: string; note: string; list: TaggedAsset[] }) {
  if (list.length === 0) return null
  return (
    <Fold title={<>{title}<span className="block text-sm font-normal text-dim">{note}</span></>} aside={list.length}>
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
