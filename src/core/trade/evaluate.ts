import type { Confidence } from '../advice.ts'
import { seriousInjury } from '../lineup.ts'
import type { Stance } from '../types.ts'
import { lineupOf, type Asset, type AssetKey, type Outlook, type TeamProfile, type TradeContext } from './context.ts'

export interface Transfer { key: AssetKey; from: number; to: number }

export interface SideResult {
  rosterId: number
  gets: AssetKey[]
  gives: AssetKey[]
  /** Package values after the best-player premium. */
  getsValue: number
  givesValue: number
  /** Change in a normal week's best lineup. */
  lineup: number
  /** Points on the bench that would beat a replacement player. */
  depth: number
  /** Players this team would have to cut to stay under the roster limit. */
  cuts: AssetKey[]
  /** Overall benefit to this team in points-per-week terms. Only comparable with itself. */
  benefit: number
}

/**
 * One great player beats two good ones, because lineup and roster spots are limited. Two equal players are worth about
 * 1.78 times one of them, not twice. The exponent is a judgment call.
 */
const PREMIUM = 1.2
export const packageValue = (values: number[]) => values.reduce((a, v) => a + v ** PREMIUM, 0) ** (1 / PREMIUM)

/** How each kind of team weighs points now against assets for later. One value unit is 1,000 on the market scale. */
const WEIGHTS: Record<'win-now' | Outlook, { points: number; value: number }> = {
  'win-now': { points: 1, value: 0.25 },
  contending: { points: 1, value: 0.9 },
  middle: { points: 0.6, value: 1.2 },
  rebuilding: { points: 0.15, value: 1.5 },
}
const weightsFor = (ctx: TradeContext, team: TeamProfile) =>
  WEIGHTS[ctx.format === 'redraft' ? 'win-now' : team.rosterId === ctx.me ? stanceOutlook(ctx.stance) : team.outlook]
const stanceOutlook = (s: Stance): 'win-now' | Outlook => s

const lineups = new WeakMap<TeamProfile, ReturnType<typeof lineupOf>>()
function currentLineup(ctx: TradeContext, team: TeamProfile) {
  let found = lineups.get(team)
  if (!found) lineups.set(team, (found = lineupOf(ctx, team.assets)))
  return found
}

/** A rebuilding team shouldn't pay for this season's points, so its lineup gain stops counting here. */
const REBUILD_POINTS_CAP = 2

export function evaluateSide(ctx: TradeContext, team: TeamProfile, transfers: Transfer[]): SideResult {
  const gets = transfers.filter((t) => t.to === team.rosterId).map((t) => t.key)
  const gives = transfers.filter((t) => t.from === team.rosterId).map((t) => t.key)
  const mine = team.rosterId === ctx.me
  // I act on the app's view. Others are assumed to go by the market.
  const value = (k: AssetKey) => (mine ? ctx.assets[k]!.worth : (ctx.assets[k]!.market ?? 0))
  const after = [...team.assets.filter((k) => !gives.includes(k)), ...gets]

  const active = (keys: AssetKey[], parked: AssetKey[]) => keys.filter((k) => ctx.assets[k]!.kind === 'player' && !parked.includes(k))
  const before = active(team.assets, team.parked).length
  const now = active(after, team.parked)
  // A team already over the limit isn't charged for that, only for what this trade adds.
  const over = Math.max(0, now.length - Math.max(ctx.rosterLimit, before))
  const cuts = over === 0 ? [] : now.filter((k) => !gets.includes(k)).sort((a, b) => value(a) - value(b) || ctx.assets[a]!.typical - ctx.assets[b]!.typical).slice(0, over)
  const kept = after.filter((k) => !cuts.includes(k))

  const old = currentLineup(ctx, team), next = lineupOf(ctx, kept)
  const bench = (keys: AssetKey[], slots: (string | null)[]) => keys.filter((k) => !slots.includes(k)).reduce((a, k) => {
    const x = ctx.assets[k]!
    return a + (x.kind === 'player' ? Math.max(0, x.typical - (ctx.replacement[x.positions[0] ?? ''] ?? Infinity)) : 0)
  }, 0)
  const getsValue = packageValue(gets.map(value))
  const givesValue = packageValue([...gives, ...cuts].map(value))
  const lineup = next.points - old.points
  const w = weightsFor(ctx, team)
  const counted = w === WEIGHTS.rebuilding ? Math.min(lineup, REBUILD_POINTS_CAP) : lineup
  return {
    rosterId: team.rosterId, gets, gives, getsValue, givesValue, lineup, cuts,
    depth: bench(kept, next.slots) - bench(team.assets, old.slots),
    benefit: counted * w.points + ((getsValue - givesValue) / 1000) * w.value,
  }
}

/** The most a trade could be worth to a team, without solving its lineup. `gain` is the lineup change if it gave nothing up. */
export function benefitCeiling(ctx: TradeContext, team: TeamProfile, gets: AssetKey[], gives: AssetKey[], gain: number): number {
  const w = weightsFor(ctx, team)
  const value = (k: AssetKey) => (team.rosterId === ctx.me ? ctx.assets[k]!.worth : (ctx.assets[k]!.market ?? 0))
  const points = Math.max(0, w === WEIGHTS.rebuilding ? Math.min(gain, REBUILD_POINTS_CAP) : gain)
  return points * w.points + ((packageValue(gets.map(value)) - packageValue(gives.map(value))) / 1000) * w.value
}
export const lineupGain = (ctx: TradeContext, team: TeamProfile, gets: AssetKey[]) => lineupOf(ctx, [...team.assets, ...gets]).points - currentLineup(ctx, team).points

/** True when every piece is on the roster it's said to come from. */
export const isValid = (ctx: TradeContext, transfers: Transfer[]) => transfers.every((t) => ctx.teams.find((x) => x.rosterId === t.from)?.assets.includes(t.key))

export const teamOf = (ctx: TradeContext, id: number) => ctx.teams.find((t) => t.rosterId === id)!

/** Market comparison of the two packages: above 1 means the receiver comes out ahead. */
export function marketRatio(ctx: TradeContext, gets: AssetKey[], gives: AssetKey[]): number {
  const sum = (keys: AssetKey[]) => packageValue(keys.map((k) => ctx.assets[k]!.market ?? 0))
  const paid = sum(gives)
  return paid === 0 ? (sum(gets) === 0 ? 1 : Infinity) : sum(gets) / paid
}

const young = (a: Asset) => a.kind === 'pick' || (a.age !== null && a.age <= 25)
/** Market value of the picks and young players in a package. */
export const futureValue = (ctx: TradeContext, keys: AssetKey[]) => packageValue(keys.map((k) => ctx.assets[k]!).filter(young).map((a) => a.market ?? 0))

export type Verdict = 'Accept' | 'Reject' | 'Negotiate'
export interface Counter { transfers: Transfer[]; change: string; me: SideResult; them: SideResult }
export interface Evaluation {
  sides: SideResult[]
  me: SideResult
  verdict: Verdict
  summary: string
  upside: string
  downside: string
  confidence: Confidence
  confidenceNote: string
  /** Market winner and margin, as a share of the bigger package. Null when it's within 5%. */
  winner: { rosterId: number; margin: number } | null
  counter: Counter | null
  /** Players no source prices, so the values leave them out. */
  unpriced: Asset[]
}

const plain = (name: string) => name.replace(/\.$/, '')

/** Confidence, upside and downside, from source agreement, health and size of the edge. */
export function judge(ctx: TradeContext, me: SideResult) {
  const all = [...me.gets, ...me.gives].map((k) => ctx.assets[k]!)
  const gets = me.gets.map((k) => ctx.assets[k]!), gives = me.gives.map((k) => ctx.assets[k]!)
  const players = all.filter((a) => a.kind === 'player')
  const missing = all.some((a) => a.market === null)
  const hurt = players.find((a) => seriousInjury(a.injury))
  const agree = players.every((a) => a.app !== null && a.market !== null && Math.abs(a.app / a.market - 1) < 0.35)
  const clear = Math.abs(me.benefit) >= WORTH_IT * 2.5
  const confidence: Confidence = missing || hurt ? 'Low' : agree ? (clear ? 'High' : 'Medium') : clear ? 'Medium' : 'Low'
  const reason = missing ? "At least one piece has no market value, so the totals leave it out."
    : hurt ? `${hurt.name} is hurt (${hurt.injury}).`
    : agree ? "The app's values and the market roughly agree on everyone involved." : 'The app and the market disagree on at least one player here.'

  const gain = me.getsValue - me.givesValue
  const youngest = gets.filter(young).sort((a, b) => (b.market ?? 0) - (a.market ?? 0))[0]
  const upside = me.lineup >= 0.5 ? `Your best lineup scores about ${me.lineup.toFixed(1)} more points in a normal week.`
    : ctx.format !== 'redraft' && youngest ? `${plain(youngest.name)} could be worth more later.`
    : gain > 0 ? 'You come out ahead on overall value.' : 'Little changes for your team this season.'
  const lost = [...gives].sort((a, b) => (b.market ?? 0) - (a.market ?? 0))[0]
  const risky = gets.find((a) => seriousInjury(a.injury))
  const downside = risky ? `${plain(risky.name)} is hurt (${risky.injury}), and may not return to form.`
    : me.lineup <= -0.5 ? `Your best lineup scores about ${Math.abs(me.lineup).toFixed(1)} fewer points in a normal week.`
    : lost ? `You lose ${plain(lost.name)}, and could regret it if the market is right and the app is wrong.` : 'You give nothing up.'
  return { confidence, confidenceNote: `${reason} A new injury or role change would alter this.`, upside, downside }
}

/** Benefit needed before a trade is worth the trouble. */
export const WORTH_IT = 0.6
/** The least another manager would plausibly accept, by market value. */
export const FAIR_FLOOR = 0.95

export function evaluateTrade(ctx: TradeContext, transfers: Transfer[]): Evaluation {
  const ids = [...new Set(transfers.flatMap((t) => [t.from, t.to]))]
  const sides = ids.map((id) => evaluateSide(ctx, teamOf(ctx, id), transfers))
  const me = sides.find((s) => s.rosterId === ctx.me)!
  const unpriced = transfers.map((t) => ctx.assets[t.key]!).filter((a) => a.market === null)
  const net = sides.map((s) => {
    const sum = (keys: AssetKey[]) => packageValue(keys.map((k) => ctx.assets[k]!.market ?? 0))
    const [g, p] = [sum(s.gets), sum(s.gives)]
    return { rosterId: s.rosterId, margin: Math.max(g, p) === 0 ? 0 : (g - p) / Math.max(g, p) }
  }).sort((a, b) => b.margin - a.margin)[0]!
  const winner = net.margin >= 0.05 ? net : null

  if (me.benefit >= WORTH_IT) {
    const lopsided = winner?.rosterId === ctx.me && winner.margin > 0.15
    return { sides, me, winner, unpriced, ...judge(ctx, me), counter: null, verdict: 'Accept', summary: `${acceptText(ctx, me)}${lopsided ? ' If you made this offer yourself, expect a no: the market has you well ahead.' : ''}` }
  }
  const counter = ids.length === 2 ? findCounter(ctx, transfers, ids.find((id) => id !== ctx.me)!) : null
  if (counter) return { sides, me, winner, unpriced, ...judge(ctx, me), counter, verdict: 'Negotiate', summary: `As offered, this doesn't help you enough. ${counter.change}` }
  return {
    sides, me, winner, unpriced, ...judge(ctx, me), counter: null, verdict: 'Reject',
    summary: me.benefit > -WORTH_IT ? "This is close to even, but it doesn't move your team forward. Making no trade is better."
      : `You give up more than you get${me.lineup < -0.5 ? ' and your lineup gets worse' : ''}.${ids.length === 2 ? ' No small change fixes it.' : ''}`,
  }
}

function acceptText(ctx: TradeContext, me: SideResult): string {
  const gain = me.getsValue - me.givesValue
  if (ctx.stance === 'rebuilding') return gain > 0 ? 'You gain long-term value, which is what a rebuild needs.' : 'Your lineup improves enough to cover the value you give up.'
  if (me.lineup >= 0.5 && gain >= 0) return 'Your lineup improves and you gain value.'
  return me.lineup >= 0.5 ? 'Your lineup improves by more than the value you give up is worth.' : 'You gain enough value to cover the small lineup change.'
}

/** Looks for the smallest one-piece change that works for both teams. */
function findCounter(ctx: TradeContext, transfers: Transfer[], other: number): Counter | null {
  const them = teamOf(ctx, other), mine = teamOf(ctx, ctx.me)
  const involved = new Set(transfers.map((t) => t.key))
  const label = (k: AssetKey) => { const a = ctx.assets[k]!; return a.kind === 'pick' ? `their ${a.name} (${a.detail})` : a.name }
  const own = (k: AssetKey) => { const a = ctx.assets[k]!; return a.kind === 'pick' ? `your ${a.name}` : a.name }
  const priced = (team: TeamProfile) => team.assets.filter((k) => !involved.has(k) && (ctx.assets[k]!.market ?? 0) > 0)
  const options: { transfers: Transfer[]; change: string; size: number }[] = []
  const sent = transfers.filter((t) => t.from === ctx.me)
  for (const k of priced(them)) options.push({ transfers: [...transfers, { key: k, from: other, to: ctx.me }], change: `Ask for ${label(k)} as well.`, size: ctx.assets[k]!.market! })
  for (const t of sent) {
    if (sent.length > 1) options.push({ transfers: transfers.filter((x) => x !== t), change: `Keep ${own(t.key)} out of the deal.`, size: ctx.assets[t.key]!.market ?? 0 })
    for (const k of priced(mine)) {
      const cheaper = (ctx.assets[t.key]!.market ?? 0) - ctx.assets[k]!.market!
      if (cheaper > 0) options.push({ transfers: [...transfers.filter((x) => x !== t), { key: k, from: ctx.me, to: other }], change: `Offer ${own(k)} instead of ${own(t.key)}.`, size: cheaper })
    }
  }
  let best: (Counter & { size: number }) | null = null
  for (const o of options.sort((a, b) => a.size - b.size)) {
    if (best && o.size > best.size) break
    const gets = o.transfers.filter((t) => t.to === other).map((t) => t.key), gives = o.transfers.filter((t) => t.from === other).map((t) => t.key)
    if (marketRatio(ctx, gets, gives) < FAIR_FLOOR) continue
    const me = evaluateSide(ctx, mine, o.transfers)
    if (me.benefit < WORTH_IT) continue
    const side = evaluateSide(ctx, them, o.transfers)
    if (side.benefit < -0.3) continue
    best = { transfers: o.transfers, change: o.change, me, them: side, size: o.size }
  }
  return best
}
