import type { Claim } from '../advice.ts'
import type { Asset, AssetKey, TradeContext } from './context.ts'
import { teamOf } from './evaluate.ts'

export type Tag = 'Sell high' | 'Hold' | 'Shop'
export type Direction = 'Rising' | 'Falling' | 'Steady'
export interface TaggedAsset { asset: Asset; tag: Tag; direction: Direction; why: Claim[] }

/** Age when a position's market value usually starts to slide. */
const DECLINE: Record<string, number> = { QB: 34, RB: 27, WR: 29, TE: 30 }

const percent = (n: number) => `${Math.round(Math.abs(n) * 100)}%`

export function direction(ctx: TradeContext, a: Asset): { direction: Direction; why: Claim } {
  const old = DECLINE[a.positions[0] ?? '']
  const change = a.trend !== null && a.market ? a.trend / a.market : 0
  if (a.kind === 'pick') return { direction: 'Rising', why: { kind: 'Opinion', text: 'Picks usually gain value as the draft gets closer.' } }
  if (ctx.format !== 'redraft' && old && a.age !== null && a.age >= old) return { direction: 'Falling', why: { kind: 'Opinion', text: `At ${a.age}, value at ${a.positions[0]} usually drops each year.` } }
  if (Math.abs(change) >= 0.08) return { direction: change > 0 ? 'Rising' : 'Falling', why: { kind: 'Fact', text: `Market value is ${change > 0 ? 'up' : 'down'} ${percent(change)} in 30 days, per FantasyCalc.` } }
  return { direction: 'Steady', why: { kind: 'Fact', text: 'Market value has barely moved in 30 days, per FantasyCalc.' } }
}

/** Labels everything I own that the market prices. */
export function tagAssets(ctx: TradeContext): TaggedAsset[] {
  const me = teamOf(ctx, ctx.me)
  return me.assets.map((k) => ctx.assets[k]!).filter((a) => (a.market ?? 0) > 0).sort((a, b) => b.market! - a.market!).map((asset) => {
    const d = direction(ctx, asset)
    const why: Claim[] = []
    let tag: Tag = 'Hold'
    const gap = asset.app === null ? null : asset.app / asset.market! - 1
    const position = asset.positions[0] ?? ''
    const aging = ctx.format !== 'redraft' && asset.age !== null && asset.age >= (DECLINE[position] ?? 99) - 1
    if (asset.kind === 'player' && gap !== null && gap <= -0.2 && asset.market! >= 500) {
      tag = 'Sell high'
      why.push({ kind: 'Opinion', text: `The market pays ${percent(asset.market! / asset.app! - 1)} more than the app thinks this player is worth.` })
    } else if (asset.kind === 'player' && ctx.stance === 'rebuilding' && aging && ctx.format !== 'redraft') {
      tag = 'Shop'
      why.push({ kind: 'Opinion', text: "You're rebuilding, and this player's best seasons will likely pass before you contend." })
    } else if (asset.kind === 'player' && me.surplus.includes(asset.key) && me.grades[position] !== 'weak') {
      tag = 'Shop'
      why.push({ kind: 'Projection', text: `Outside your best lineup, and you have cover at ${position}.` })
    } else if (asset.kind === 'pick' && (ctx.stance === 'win-now' || ctx.stance === 'contending')) {
      tag = 'Shop'
      why.push({ kind: 'Opinion', text: "You're trying to win now, so a pick is worth more as part of a deal for a starter." })
    } else if (gap !== null && gap >= 0.2) {
      why.push({ kind: 'Opinion', text: `The app values this player ${percent(gap)} above the market, so selling now would be cheap.` })
    } else if (asset.app === null && asset.kind === 'player') {
      why.push({ kind: 'Opinion', text: "The app's numbers see a replacement-level player, but it can't judge potential well. The market is the better guide here." })
    } else {
      why.push({ kind: 'Opinion', text: asset.kind === 'pick' ? 'A rebuild runs on picks. Move one only for a clear win.' : 'The app agrees with the trade value, so only a good offer should move you.' })
    }
    return { asset, tag, direction: d.direction, why: [...why, d.why] }
  })
}

export interface BuyLow { asset: Asset; rosterId: number; discount: number; why: Claim[] }

/** Players on other teams the app rates well above their price. */
export function buyLow(ctx: TradeContext, limit = 12): BuyLow[] {
  const owner = new Map<AssetKey, number>(ctx.teams.flatMap((t) => t.assets.map((k) => [k, t.rosterId] as const)))
  return Object.values(ctx.assets).flatMap((asset): BuyLow[] => {
    const rosterId = owner.get(asset.key)
    if (asset.kind !== 'player' || rosterId === undefined || rosterId === ctx.me || !asset.market || asset.market < 800 || asset.app === null) return []
    const discount = asset.app / asset.market - 1
    if (discount < 0.2) return []
    // A rebuilder has no use for a bargain who will soon decline.
    if (ctx.stance === 'rebuilding' && asset.age !== null && asset.age >= (DECLINE[asset.positions[0] ?? ''] ?? 99) - 1) return []
    const team = teamOf(ctx, rosterId)
    const why: Claim[] = [{ kind: 'Opinion', text: `The app values ${asset.name} ${percent(discount)} above the market.` }]
    if (team.surplus.includes(asset.key)) why.push({ kind: 'Projection', text: `Doesn't crack ${team.name}'s best lineup.` })
    if (asset.trend !== null && asset.trend < -asset.market * 0.05) why.push({ kind: 'Fact', text: `Market value is down ${percent(asset.trend / asset.market)} in 30 days, per FantasyCalc.` })
    if (asset.injury) why.push({ kind: 'Fact', text: `Listed as ${asset.injury} by Sleeper.` })
    if (asset.marketKnowsMore) why.push({ kind: 'Opinion', text: "The app's value doesn't include whatever caused this, so the low price may be deserved." })
    return [{ asset, rosterId, discount, why }]
  }).sort((a, b) => Number(a.asset.marketKnowsMore) - Number(b.asset.marketKnowsMore) || b.asset.app! - b.asset.market! - (a.asset.app! - a.asset.market!)).slice(0, limit)
}
