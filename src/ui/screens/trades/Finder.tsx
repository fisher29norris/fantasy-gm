import { useState } from 'react'
import type { TradeContext } from '../../../core/trade/context.ts'
import type { Transfer } from '../../../core/trade/evaluate.ts'
import type { Tier, TradeIdea } from '../../../core/trade/finder.ts'
import { Button, Card, ClaimLine } from '../../parts.tsx'
import { useTrades } from '../../useTrades.ts'
import { AssetRow, signed, whole } from './parts.tsx'

export function Finder({ ctx, onOpen }: { ctx: TradeContext; onOpen: (t: Transfer[]) => void }) {
  const { ideas, error } = useTrades(ctx)
  if (error) return <Card><p>{error}</p></Card>
  if (!ideas) return <Card><p className="text-dim">Searching every roster for trades that help both teams. This can take several seconds.</p></Card>
  if (ideas.length === 0) return <Card title="No good trades right now"><p className="text-dim">Nothing helps you, meets a need for the other team and stays near market value. Standing pat is the better move.</p></Card>
  return (
    <>
      <p className="text-sm text-dim">{ideas.length} {ideas.length === 1 ? 'idea' : 'ideas'}, best first. Each helps your team, meets a need for theirs and stays near market value.</p>
      {ideas.map((idea) => <Idea key={`${idea.partner}:${idea.gets.join()}`} ctx={ctx} idea={idea} onOpen={onOpen} />)}
      {(ctx.leagueTrades ?? 0) < 8 && <p className="text-sm text-dim">This league has too few trades this season to learn from, so chances of acceptance use rosters and values alone.</p>}
    </>
  )
}

function Idea({ ctx, idea, onOpen }: { ctx: TradeContext; idea: TradeIdea; onOpen: (t: Transfer[]) => void }) {
  const [tier, setTier] = useState<Tier>('Fair')
  const offer = idea.offers.find((o) => o.tier === tier) ?? idea.offers[0]!
  const partner = ctx.teams.find((t) => t.rosterId === idea.partner)!
  const sum = (keys: string[]) => whole(keys.reduce((a, k) => a + (ctx.assets[k]!.market ?? 0), 0))
  return (
    <section className="rounded-2xl border border-line bg-card">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <div>
          <h2 className="text-lg leading-snug font-bold">Get {idea.gets.map((k) => ctx.assets[k]!.name).join(' and ')}</h2>
          <p className="text-sm text-dim">From {partner.name}{ctx.format !== 'redraft' && `, ${partner.outlook === 'middle' ? 'in the middle' : partner.outlook}`}</p>
        </div>
        <div role="group" aria-label="Offer" className="flex rounded-xl bg-raised p-1">
          {idea.offers.map((o) => (
            <button key={o.tier} type="button" aria-pressed={o === offer} onClick={() => setTier(o.tier)} className={`min-h-11 flex-1 rounded-lg px-1 text-sm font-semibold ${o === offer ? 'bg-card text-ink' : 'text-dim'}`}>{o.tier}</button>
          ))}
        </div>
        {offer.tier === 'Aggressive' && <p className="text-sm text-dim">This is the most you should pay.</p>}
        <Side title="You send" total={sum(offer.gives)}>{offer.gives.map((k) => <li key={k}><AssetRow asset={ctx.assets[k]!} /></li>)}</Side>
        <Side title="You get" total={sum(offer.gets)}>{offer.gets.map((k) => <li key={k}><AssetRow asset={ctx.assets[k]!} /></li>)}</Side>
        <dl className="grid grid-cols-3 gap-2">
          <Stat label="Your lineup" value={signed(offer.me.lineup)} />
          <Stat label="Their lineup" value={signed(offer.them.lineup)} />
          <Stat label="They say yes" value={offer.likelihood} />
        </dl>
      </div>
      <details className="group border-t border-line">
        <summary className="flex min-h-12 items-center justify-between px-4 font-semibold text-accent">
          Why, and what to send
          <svg viewBox="0 0 20 20" className="size-4 group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 8 5 5 5-5" /></svg>
        </summary>
        <div className="grid gap-3 px-4 pb-4 text-[0.9375rem]">
          <ul className="grid gap-2">{offer.why.map((c) => <ClaimLine key={c.text} claim={c} />)}</ul>
          <Reasons title="Why they might say yes" list={offer.whyYes} />
          <Reasons title="Why they might say no" list={offer.whyNo} />
          <p><b>Upside.</b> {offer.upside}</p>
          <p><b>Downside.</b> {offer.downside}</p>
          <p><b>{offer.confidence} confidence.</b> {offer.confidenceNote} Helps you {offer.helps === 'Win now' ? 'win now' : offer.helps === 'Build value' ? 'build value' : 'win now and build value'}.</p>
          {offer.me.cuts.length > 0 && <p><b>Roster.</b> You'd need to cut {offer.me.cuts.map((k) => ctx.assets[k]!.name).join(' and ')}.</p>}
          <Message key={offer.message} text={offer.message} />
          <Button quiet onClick={() => onOpen(offer.transfers)}>Open in calculator</Button>
          <p className="text-sm text-dim">Lineup numbers are points in a normal week. The chance they say yes is the app's estimate, not a prediction from their history.</p>
        </div>
      </details>
    </section>
  )
}

const Side = ({ title, total, children }: { title: string; total: string; children: React.ReactNode }) => (
  <div><h3 className="flex justify-between text-sm font-semibold text-dim"><span>{title}</span><span className="tabular-nums">{total} market</span></h3><ul>{children}</ul></div>
)
const Stat = ({ label, value }: { label: string; value: string }) => <div><dt className="text-sm text-dim">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>
const Reasons = ({ title, list }: { title: string; list: string[] }) => <div><h3 className="font-semibold">{title}</h3><ul className="list-disc pl-5">{list.map((x) => <li key={x}>{x}</li>)}</ul></div>

function Message({ text }: { text: string }) {
  const [value, setValue] = useState(text)
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <div className="grid gap-2">
      <label className="grid gap-1"><span className="font-semibold">Message to copy</span>
        <textarea value={value} onChange={(e) => { setValue(e.target.value); setCopied(null) }} rows={5} className="w-full rounded-xl border border-line bg-bg p-3 text-base" />
      </label>
      <Button onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy message'}</Button>
      {copied === false && <p className="text-sm text-bad">Copying was blocked. Select the text and copy it by hand.</p>}
      <p className="text-sm text-dim">The app never sends anything.</p>
    </div>
  )
}
