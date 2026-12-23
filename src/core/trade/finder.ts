import { seriousInjury } from '../lineup.ts'
import type { Claim, Confidence } from '../advice.ts'
import type { Asset, AssetKey, TeamProfile, TradeContext } from './context.ts'
import { benefitCeiling, evaluateSide, futureValue, judge, lineupGain, marketRatio, teamOf, WORTH_IT, type SideResult, type Transfer } from './evaluate.ts'

export type Tier = 'Conservative' | 'Fair' | 'Aggressive'
export type Likelihood = 'Good chance' | 'Possible' | 'Long shot'

export interface Offer {
  tier: Tier
  transfers: Transfer[]
  gives: AssetKey[]
  gets: AssetKey[]
  /** What they receive over what they give up, at market prices. */
  ratio: number
  me: SideResult
  them: SideResult
  likelihood: Likelihood
  why: Claim[]
  whyYes: string[]
  whyNo: string[]
  upside: string
  downside: string
  confidence: Confidence
  confidenceNote: string
  helps: 'Win now' | 'Build value' | 'Both'
  /** A note to the other manager. The app never sends it. */
  message: string
}
type Draft = Pick<Offer, 'tier' | 'transfers' | 'gives' | 'gets' | 'ratio' | 'me' | 'them' | 'likelihood'>

export interface TradeIdea { partner: number; gets: AssetKey[]; offers: Offer[]; score: number }

/** Share of market value the other side gets back. Aggressive is the most the app would pay. */
const BANDS: Record<Tier, [number, number]> = { Conservative: [0.9, 0.98], Fair: [0.98, 1.06], Aggressive: [1.06, 1.16] }
/** Pieces worth less than this are throw-ins that clutter an offer. */
const MIN_PIECE = 0.06
const MAX_IDEAS = 12
/** Below this, a trade isn't worth a manager's time. */
const MIN_SCORE = 0.2
/** The finder lists ideas to consider, so its bar sits a little below the calculator's Accept. */
const ENOUGH = WORTH_IT * 0.7

/** The least a trade must be worth to the other team. */
const THEIR_FLOOR: Record<Tier, number> = { Conservative: -0.1, Fair: 0.15, Aggressive: 0.15 }

const subsets = (keys: AssetKey[]) => {
  const out: AssetKey[][] = keys.map((k) => [k])
  keys.forEach((a, i) => keys.slice(i + 1).forEach((b) => out.push([a, b])))
  return out
}

export function findTrades(ctx: TradeContext): TradeIdea[] {
  const mine = teamOf(ctx, ctx.me)
  const market = (k: AssetKey) => ctx.assets[k]!.market ?? 0
  const top = (team: TeamProfile) => {
    const priced = team.assets.filter((k) => market(k) > 0).sort((a, b) => market(b) - market(a))
    return [...new Set([...priced.filter((k) => ctx.assets[k]!.kind === 'player').slice(0, 13), ...priced.filter((k) => ctx.assets[k]!.kind === 'pick').slice(0, 6)])]
  }
  const mySets = subsets(top(mine)).filter((gives) => clean(ctx, gives))
  const ideas: TradeIdea[] = []

  for (const partner of ctx.teams) {
    if (partner.rosterId === ctx.me) continue
    const theirGain = mySets.map((gives) => lineupGain(ctx, partner, gives))
    for (const gets of subsets(top(partner))) {
      if (!clean(ctx, gets)) continue
      const myGain = lineupGain(ctx, mine, gets)
      const byTier: Partial<Record<Tier, Draft & { fit: number }>> = {}
      for (const [i, gives] of mySets.entries()) {
        if (!sensible(ctx, gives, gets)) continue
        const ratio = marketRatio(ctx, gives, gets)
        const tier = (Object.keys(BANDS) as Tier[]).find((t) => ratio >= BANDS[t][0] && ratio < BANDS[t][1])
        if (!tier) continue
        // Most pairs fail even on the best case, which is far cheaper to check than two lineups.
        const enough = tier === 'Aggressive' ? ENOUGH / 2 : ENOUGH
        if (benefitCeiling(ctx, mine, gets, gives, myGain) < enough) continue
        if (benefitCeiling(ctx, partner, gives, gets, theirGain[i]!) < THEIR_FLOOR[tier]) continue
        const transfers = [...gives.map((key) => ({ key, from: ctx.me, to: partner.rosterId })), ...gets.map((key) => ({ key, from: partner.rosterId, to: ctx.me }))]
        const me = evaluateSide(ctx, mine, transfers)
        // A rebuild never trades its future for older players.
        if (ctx.stance === 'rebuilding' && futureValue(ctx, gets) < futureValue(ctx, gives) * 0.95) continue
        if (me.benefit < enough) continue
        const them = evaluateSide(ctx, partner, transfers)
        if (!worksForThem(ctx, partner, them, tier)) continue
        const fit = me.benefit + them.benefit * 0.8 - (gives.length + gets.length) * 0.15
        if (!byTier[tier] || fit > byTier[tier].fit) byTier[tier] = { tier, transfers, gives, gets, ratio, me, them, fit, likelihood: chance(ctx, partner, them, ratio) }
      }
      const fair = byTier.Fair
      if (!fair) continue
      if (Object.values(byTier).every((o) => o.likelihood === 'Long shot')) continue
      const offers = (['Conservative', 'Fair', 'Aggressive'] as Tier[]).flatMap((t) => { const { fit: _, ...d } = byTier[t] ?? { fit: 0 }; return 'tier' in d ? [describe(ctx, partner, d)] : [] })
      const score = fair.me.benefit + Math.min(2, fair.them.benefit) * 0.5 + { 'Good chance': 1, Possible: 0.4, 'Long shot': -0.6 }[fair.likelihood]
      if (score > MIN_SCORE) ideas.push({ partner: partner.rosterId, gets, offers, score })
    }
  }
  return diversify(ideas.sort((a, b) => b.score - a.score))
}

/** No side sends a star with a scrap, and nobody trades one kicker for another. */
function clean(ctx: TradeContext, keys: AssetKey[]): boolean {
  const values = keys.map((k) => ctx.assets[k]!.market ?? 0)
  return Math.min(...values) >= Math.max(...values) * MIN_PIECE
}

/** Drops shapes people laugh at. */
function sensible(ctx: TradeContext, gives: AssetKey[], gets: AssetKey[]): boolean {
  const best = (keys: AssetKey[]) => Math.max(...keys.map((k) => ctx.assets[k]!.market ?? 0))
  // Two lesser pieces for a star needs one of them to be close to the star in value.
  if (best(gives) < best(gets) * 0.7 || best(gets) < best(gives) * 0.6) return false
  // Pick-for-pick swaps don't help anyone's lineup.
  return [...gives, ...gets].some((k) => ctx.assets[k]!.kind === 'player')
}

function worksForThem(ctx: TradeContext, team: TeamProfile, them: SideResult, tier: Tier): boolean {
  if (them.benefit < THEIR_FLOOR[tier]) return false
  if (them.lineup < -4 && team.outlook !== 'rebuilding') return false
  return meetsNeed(ctx, team, them)
}

const youngOrPick = (a: Asset) => a.kind === 'pick' || (a.age !== null && a.age <= 25)

/** The trade has to fix something for them: a better lineup, or future assets if they aren't trying to win now. */
function meetsNeed(ctx: TradeContext, team: TeamProfile, them: SideResult): boolean {
  if (ctx.format === 'redraft' || team.outlook === 'contending') return them.lineup >= 0.5
  const gain = futureValue(ctx, them.gets) - futureValue(ctx, them.gives)
  if (team.outlook === 'rebuilding') return gain > futureValue(ctx, them.gives) * 0.1
  return them.lineup >= 0.5 || (gain > 0 && them.gets.some((k) => ctx.assets[k]!.kind === 'pick'))
}

function chance(ctx: TradeContext, team: TeamProfile, them: SideResult, ratio: number): Likelihood {
  let points = (ratio - 1) * 10 + Math.min(1.5, Math.max(-1, them.benefit)) + (them.lineup >= 1 ? 0.5 : 0)
  if (team.trades !== null && (ctx.leagueTrades ?? 0) >= 8) points += team.trades === 0 ? -0.8 : team.trades >= 4 ? 0.4 : 0
  const mainPiece = [...them.gives].sort((a, b) => (ctx.assets[b]!.market ?? 0) - (ctx.assets[a]!.market ?? 0))[0]
  // Managers hold on to the face of their team.
  if (mainPiece && team.assets.every((k) => (ctx.assets[k]!.market ?? 0) <= (ctx.assets[mainPiece]!.market ?? 0))) points -= 0.8
  return points >= 1.4 ? 'Good chance' : points >= 0.4 ? 'Possible' : 'Long shot'
}

function diversify(ideas: TradeIdea[]): TradeIdea[] {
  const out: TradeIdea[] = []
  const count = new Map<string, number>()
  const seen = (k: string) => count.get(k) ?? 0
  for (const idea of ideas) {
    const fair = idea.offers.find((o) => o.tier === 'Fair')!
    const wants = idea.gets.map((k) => `get:${k}`), sends = fair.gives.map((k) => `give:${k}`), team = `team:${idea.partner}`
    if (seen(team) >= 3 || wants.some((k) => seen(k) >= 1) || sends.some((k) => seen(k) >= 3)) continue
    for (const k of [...wants, ...sends, team]) count.set(k, seen(k) + 1)
    out.push(idea)
    if (out.length === MAX_IDEAS) break
  }
  return out
}

const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}`
export const list = (ctx: TradeContext, keys: AssetKey[]) => {
  const names = keys.map((k) => { const a = ctx.assets[k]!; return a.kind === 'pick' ? `a ${a.name} (${a.detail})` : a.name })
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
const shortList = (ctx: TradeContext, keys: AssetKey[], owner: 'my' | 'your') =>
  keys.map((k) => {
    const a = ctx.assets[k]!
    if (a.kind === 'player') return a.name
    // Name the original team only when the pick has already changed hands.
    const original = ctx.teams.find((t) => k.endsWith(`-${t.rosterId}`))
    return `${owner} ${a.name}${original && !original.assets.includes(k) ? ` (from ${original.name})` : ''}`
  }).join(' and ')

/** Positions among `keys` that match a grade on this team. */
const positionsAt = (ctx: TradeContext, team: TeamProfile, keys: AssetKey[], grade: string) =>
  [...new Set(keys.map((k) => ctx.assets[k]!.positions[0]).filter((p): p is string => p !== undefined && team.grades[p] === grade))]

function describe(ctx: TradeContext, partner: TeamProfile, offer: Draft): Offer {
  const mine = teamOf(ctx, ctx.me)
  const { me, them, gets, gives } = offer
  const rebuilding = ctx.stance === 'rebuilding'
  const why: Claim[] = []
  if (Math.abs(me.lineup) >= 0.3) why.push({ kind: 'Projection', text: `Your best lineup changes by ${signed(me.lineup)} points in a normal week.` })
  const gain = me.getsValue - me.givesValue
  if (Math.abs(gain) >= 100) why.push({ kind: 'Opinion', text: `By the app's values you ${gain > 0 ? 'gain' : 'give up'} about ${Math.round(Math.abs(gain)).toLocaleString('en-US')}.` })
  for (const p of positionsAt(ctx, mine, gets, 'weak').slice(0, 1)) why.push({ kind: 'Projection', text: `${p} is one of your weakest spots compared with the league.` })
  const bargain = gets.map((k) => ctx.assets[k]!).find((a) => a.app !== null && a.market !== null && a.app > a.market * 1.15)
  if (bargain) why.push({ kind: 'Opinion', text: `The app rates ${bargain.name} above the market price.` })
  if (rebuilding && gets.some((k) => youngOrPick(ctx.assets[k]!))) why.push({ kind: 'Opinion', text: 'It moves value into players and picks who will matter when you contend.' })

  const whyYes: string[] = []
  if (them.lineup >= 0.5) whyYes.push(`Their best lineup improves by about ${them.lineup.toFixed(1)} points a week.`)
  for (const p of positionsAt(ctx, partner, gives, 'weak')) whyYes.push(`They're thin at ${p}, and you'd be sending one.`)
  const spare = gets.filter((k) => partner.surplus.includes(k))
  if (spare.length) whyYes.push(`${list(ctx, spare)} ${spare.length > 1 ? "don't" : "doesn't"} crack their best lineup.`)
  if (partner.outlook === 'rebuilding' && ctx.format !== 'redraft' && gives.some((k) => youngOrPick(ctx.assets[k]!))) whyYes.push('They look like a rebuilding team, and this adds youth or picks.')
  const most = (keys: AssetKey[]) => Math.max(...keys.map((k) => ctx.assets[k]!.market ?? 0))
  const star = gives.find((k) => (ctx.assets[k]!.market ?? 0) === most(gives))!
  if (most(gives) > most(gets) * 1.05) whyYes.push(`They'd get the best single piece in the deal: ${ctx.assets[star]!.name.replace(/\.$/, '')}.`)
  if (offer.ratio >= 1.02) whyYes.push(`Market values favor them by about ${Math.round((offer.ratio - 1) * 100)}%.`)

  if (!whyYes.length) whyYes.push('The market sees it as close to even.')

  const whyNo: string[] = []
  const lead = [...gets].sort((a, b) => (ctx.assets[b]!.market ?? 0) - (ctx.assets[a]!.market ?? 0))[0]!
  const best = Math.max(...gives.map((k) => ctx.assets[k]!.market ?? 0))
  if ((ctx.assets[lead]!.market ?? 0) > best) whyNo.push(`They'd be giving up the best single piece in the deal: ${ctx.assets[lead]!.name.replace(/\.$/, '')}.`)
  if (them.lineup < -0.5) whyNo.push(`Their lineup loses about ${Math.abs(them.lineup).toFixed(1)} points a week right away.`)
  if (them.cuts.length) whyNo.push(`They'd have to cut ${list(ctx, them.cuts)} to make room.`)
  const hurt = gives.map((k) => ctx.assets[k]!).find((a) => seriousInjury(a.injury))
  if (hurt) whyNo.push(`${hurt.name} is hurt (${hurt.injury}).`)
  const falling = gives.map((k) => ctx.assets[k]!).find((a) => a.trend !== null && a.market !== null && a.trend < -a.market * 0.08)
  if (falling) whyNo.push(`${falling.name}'s market value has dropped over the past 30 days.`)
  if (partner.trades === 0 && (ctx.leagueTrades ?? 0) >= 8) whyNo.push('They have made no trades this season.')
  if (them.benefit < 0.4) whyNo.push('The gain for them is small, so they may not bother.')
  if (offer.ratio < 0.97) whyNo.push(`Market values favor you by about ${Math.round((1 - offer.ratio) * 100)}%.`)
  if (!whyNo.length) whyNo.push('They may simply value their own player more than the market does.')

  return {
    ...offer, ...judge(ctx, me), why: why.slice(0, 4), whyYes: whyYes.slice(0, 3), whyNo: whyNo.slice(0, 3),
    helps: me.lineup >= 0.5 && gain >= 0 ? 'Both' : me.lineup >= 0.5 ? 'Win now' : 'Build value',
    message: draft(ctx, partner, offer),
  }
}

/** A short note the user can edit and send. The app never sends anything. */
function draft(ctx: TradeContext, partner: TeamProfile, offer: Pick<Offer, 'gives' | 'gets' | 'them'>): string {
  const need = positionsAt(ctx, partner, offer.gives, 'weak')[0]
  const reason = need ? `Looks like you could use a ${need}, ` : offer.them.lineup >= 0.5 ? 'I think this helps your lineup, ' : partner.outlook === 'rebuilding' ? 'Thought this could help you build for next year, ' : 'Had an idea that could work for both of us, '
  return `Hey ${partner.manager}, ${reason.charAt(0).toLowerCase()}${reason.slice(1)}so I wanted to float one: ${shortList(ctx, offer.gives, 'my')} for ${shortList(ctx, offer.gets, 'your')}. Open to it, or is there something close that works better for you?`
}
