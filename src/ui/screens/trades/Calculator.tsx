import { useEffect, useMemo, useRef, useState } from 'react'
import type { AssetKey, TradeContext } from '../../../core/trade/context.ts'
import { evaluateTrade, teamOf, type Evaluation, type Transfer } from '../../../core/trade/evaluate.ts'
import { Button, Card, ClaimLine } from '../../parts.tsx'
import { AssetRow, signed, whole } from './parts.tsx'

const VERDICT_TONE = { Accept: 'bg-accent text-on-accent', Negotiate: 'bg-warn-bg text-warn', Reject: 'bg-bad text-bg' } as const
const MAX_TEAMS = 3

export function Calculator({ ctx, transfers, setTransfers, source }: { ctx: TradeContext; transfers: Transfer[]; setTransfers: (t: Transfer[]) => void; source: string }) {
  /** Which side the picker is adding to: my roster, or everyone else's. */
  const [picking, setPicking] = useState<'mine' | 'theirs' | null>(null)
  const others = useMemo(() => [...new Set(transfers.flatMap((t) => [t.from, t.to]).filter((id) => id !== ctx.me))], [transfers, ctx.me])
  const [start, setStart] = useState<number | null>(null)
  const partners = others.length ? others : start !== null ? [start] : []
  const ready = transfers.some((t) => t.from === ctx.me || t.to === ctx.me) && transfers.length > 1 && partners.every((id) => transfers.some((t) => t.from === id) && transfers.some((t) => t.to === id)) && transfers.some((t) => t.from === ctx.me) && transfers.some((t) => t.to === ctx.me)
  const result = useMemo(() => (ready ? evaluateTrade(ctx, transfers) : null), [ctx, transfers, ready])

  const toggle = (key: AssetKey, from: number) => {
    if (transfers.some((t) => t.key === key)) return setTransfers(transfers.filter((t) => t.key !== key))
    const to = from === ctx.me ? partners[0] : ctx.me
    if (to !== undefined) setTransfers([...transfers, { key, from, to }])
  }
  const teams = [ctx.me, ...partners]
  const name = (id: number) => (id === ctx.me ? 'You' : teamOf(ctx, id).name)
  return (
    <>
      <label className="grid gap-1">
        <span className="text-sm font-semibold">Trade with</span>
        <select value={partners[0] ?? ''} onChange={(e) => { setTransfers([]); setStart(Number(e.target.value)) }} className="h-12 w-full truncate rounded-xl border border-line bg-card px-3">
          <option value="" disabled>Choose a team, or just search a player below</option>
          {ctx.teams.filter((t) => t.rosterId !== ctx.me).map((t) => <option key={t.rosterId} value={t.rosterId}>{t.name}</option>)}
        </select>
      </label>
      {teams.map((id) => {
        const sends = transfers.filter((t) => t.from === id)
        return (
          <Card key={id} title={id === ctx.me ? 'You send' : `${name(id)} sends`} aside={sends.length ? `Trade value ${whole(sends.reduce((a, t) => a + (ctx.assets[t.key]!.market ?? 0), 0))}` : undefined}>
            <ul>
              {sends.map((t) => (
                <li key={t.key} className="border-b border-line last:border-0">
                  <div className="flex items-center gap-1">
                    <div className="min-w-0 flex-1"><AssetRow asset={ctx.assets[t.key]!} /></div>
                    <button type="button" aria-label={`Remove ${ctx.assets[t.key]!.name}`} onClick={() => toggle(t.key, id)} className="grid size-11 shrink-0 place-items-center text-dim">
                      <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 5 10 10M15 5 5 15" /></svg>
                    </button>
                  </div>
                  {teams.length > 2 && (
                    <label className="mb-2 flex items-center gap-2 text-sm"><span className="text-dim">Goes to</span>
                      <select value={t.to} onChange={(e) => setTransfers(transfers.map((x) => (x === t ? { ...x, to: Number(e.target.value) } : x)))} className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-card px-2">
                        {teams.filter((x) => x !== id).map((x) => <option key={x} value={x}>{name(x)}</option>)}
                      </select>
                    </label>
                  )}
                </li>
              ))}
            </ul>
            {(id === ctx.me || id === partners[0]) && <div className="mt-2 grid"><Button quiet onClick={() => setPicking(id === ctx.me ? 'mine' : 'theirs')} disabled={id === ctx.me && partners.length === 0}>Add player or pick</Button></div>}
          </Card>
        )
      })}
      {partners.length === 0 && <Button onClick={() => setPicking('theirs')}>Search for a player to get</Button>}
      {partners.length > 0 && partners.length < MAX_TEAMS - 1 && transfers.length > 0 && <p className="text-sm text-dim">For a three-team trade, add a player from a third team.</p>}
      {transfers.length > 0 && <Button quiet onClick={() => { setTransfers([]); setStart(null) }}>Clear trade</Button>}
      {result ? <Result ctx={ctx} result={result} source={source} name={name} onCounter={setTransfers} />
        : transfers.length > 0 && <p role="status" className="text-dim">Every team needs to send and receive something before there's a verdict.</p>}
      {picking && <Picker ctx={ctx} side={picking} partners={partners} transfers={transfers} toggle={toggle} result={result} onClose={() => setPicking(null)} />}
    </>
  )
}

function Result({ ctx, result, source, name, onCounter }: { ctx: TradeContext; result: Evaluation; source: string; name: (id: number) => string; onCounter: (t: Transfer[]) => void }) {
  const { me, winner, counter } = result
  const total = (keys: AssetKey[]) => whole(keys.reduce((a, k) => a + (ctx.assets[k]!.market ?? 0), 0))
  return (
    <section aria-live="polite" className="rounded-2xl border-2 border-accent bg-card p-4">
      <div className="flex items-center gap-3">
        <span className={`rounded-lg px-3 py-1.5 text-lg font-bold ${VERDICT_TONE[result.verdict]}`}>{result.verdict}</span>
        <span className="text-sm">{result.confidence} confidence</span>
      </div>
      <p className="mt-2">{result.summary}</p>
      {counter && (
        <div className="mt-3 grid gap-2 rounded-xl bg-raised p-3">
          <p className="font-semibold">Counteroffer</p>
          <p className="text-sm"><b>You send:</b> {counter.me.gives.map((k) => ctx.assets[k]!.name).join(', ')}</p>
          <p className="text-sm"><b>You get:</b> {counter.me.gets.map((k) => ctx.assets[k]!.name).join(', ')}</p>
          <p className="text-sm">Your lineup {signed(counter.me.lineup)}, theirs {signed(counter.them.lineup)}.</p>
          <Button onClick={() => onCounter(counter.transfers)}>Load counteroffer</Button>
        </div>
      )}
      <ul className="mt-3 grid gap-2 text-[0.9375rem]">
        <ClaimLine claim={{ kind: 'Fact', text: `Trade value: you send ${total(me.gives)} and get ${total(me.gets)}. ${source}.` }} />
        <ClaimLine claim={{ kind: 'Opinion', text: `${winner ? `${name(winner.rosterId)} ${winner.rosterId === ctx.me ? 'win' : 'wins'} by about ${Math.round(winner.margin * 100)}%` : "It's close to even"} once the best single piece gets a premium.` }} />
        <ClaimLine claim={{ kind: 'Projection', text: `Your starting lineup scores ${signed(me.lineup)} points a week when healthy.` }} />
        <ClaimLine claim={{ kind: 'Projection', text: `Your bench gets ${Math.abs(me.depth) < 0.5 ? 'about the same' : me.depth > 0 ? 'deeper' : 'thinner'} (${signed(me.depth)} extra points a week from backups worth starting).` }} />
        <ClaimLine claim={{ kind: 'Opinion', text: `By the app's values you ${me.getsValue >= me.givesValue ? 'gain' : 'lose'} ${whole(Math.abs(me.getsValue - me.givesValue))} in trade value.` }} />
      </ul>
      <div className="mt-3 grid gap-2 text-[0.9375rem]">
        <p><b>Upside.</b> {result.upside}</p>
        <p><b>Downside.</b> {result.downside}</p>
        <p><b>Confidence.</b> {result.confidenceNote}</p>
        {result.sides.filter((s) => s.rosterId !== ctx.me).map((s) => <p key={s.rosterId}><b>{name(s.rosterId)}.</b> Lineup {signed(s.lineup)} points a week.{s.cuts.length > 0 && ` They'd have to cut ${s.cuts.map((k) => ctx.assets[k]!.name).join(' and ')}.`}</p>)}
        {me.cuts.length > 0 && <p><b>Roster limit.</b> You'd have to cut {me.cuts.map((k) => ctx.assets[k]!.name).join(' and ')}.</p>}
        {result.unpriced.length > 0 && <p><b>Not listed.</b> No source prices {result.unpriced.map((a) => a.name).join(', ')}, so the totals leave them out.</p>}
      </div>
    </section>
  )
}

function Picker({ ctx, side, partners, transfers, toggle, result, onClose }: {
  ctx: TradeContext; side: 'mine' | 'theirs'; partners: number[]; transfers: Transfer[]; toggle: (k: AssetKey, from: number) => void; result: Evaluation | null; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  useEffect(() => { ref.current?.showModal() }, [])
  const query = text.trim().toLowerCase()
  const rows = useMemo(() => {
    // Without a search, show the current partner. A search covers the league, until three teams are in.
    const full = partners.length >= MAX_TEAMS - 1
    const teams = side === 'mine' ? [teamOf(ctx, ctx.me)] : ctx.teams.filter((t) => t.rosterId !== ctx.me && (full || !query && partners.length ? partners.includes(t.rosterId) : true))
    return teams.flatMap((t) => t.assets.map((k) => ({ asset: ctx.assets[k]!, team: t })))
      .filter(({ asset }) => `${asset.name} ${asset.detail}`.toLowerCase().includes(query))
      .sort((a, b) => (b.asset.market ?? -1) - (a.asset.market ?? -1)).slice(0, 50)
  }, [ctx, side, partners, query])
  const chosen = new Set(transfers.map((t) => t.key))
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close() }} aria-label="Add player or pick"
      className="fixed inset-x-0 top-auto bottom-0 m-0 mx-auto h-[88dvh] max-h-none w-full max-w-xl rounded-t-3xl border border-line bg-card text-ink backdrop:bg-black/50">
      <div className="flex h-full flex-col">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-b border-line p-4">
          <div className="flex gap-2">
            <input type="search" aria-label="Search players and picks" value={text} onChange={(e) => setText(e.target.value)} placeholder={side === 'mine' ? 'Search your players and picks' : 'Search players and picks'} autoCorrect="off" spellCheck={false}
              className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3" />
            <Button onClick={() => ref.current?.close()}>Done</Button>
          </div>
          <p role="status" className="text-sm">{result ? <><b>{result.verdict}.</b> Lineup {signed(result.me.lineup)}. {result.counter?.change}</> : 'Tap to add or remove.'}</p>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[env(safe-area-inset-bottom)]">
          {rows.length === 0 && <li className="py-4 text-dim">Nothing matches.</li>}
          {rows.map(({ asset, team }) => {
            const on = chosen.has(asset.key)
            return (
              <li key={asset.key} className="border-b border-line last:border-0">
                <AssetRow asset={asset} note={side === 'theirs' ? team.name : undefined} pressed={on} onTap={() => toggle(asset.key, team.rosterId)}
                  right={<span className="flex items-center gap-2"><b>{asset.market === null ? 'Not listed' : whole(asset.market)}</b><span aria-hidden className={`grid size-7 place-items-center rounded-full text-lg leading-none font-bold ${on ? 'bg-accent text-on-accent' : 'bg-raised'}`}>{on ? '✓' : '+'}</span></span>} />
              </li>
            )
          })}
        </ul>
      </div>
    </dialog>
  )
}
