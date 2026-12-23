import type { LeagueNumbers, Market } from '../numbers.ts'
import { isOut, seriousInjury } from '../lineup.ts'
import { futurePicks } from '../picks.ts'
import { standings } from '../standings.ts'
import type { Format, League, Stance } from '../types.ts'
import { optimize, type Candidate } from '../optimizer.ts'

/** Plain data for every trade question, so it can be handed to a web worker. */

export type AssetKey = string
export interface Asset {
  key: AssetKey
  kind: 'player' | 'pick'
  name: string
  /** Empty for picks. */
  positions: string[]
  detail: string
  age: number | null
  injury: string | null
  /** Points in a normal week. Zero for picks. */
  typical: number
  /** What other managers pay. Null when no source lists it. */
  market: number | null
  /** The app's value on the market's scale. Null when the app rates the player at replacement level or can't judge. */
  app: number | null
  /** What the app would act on: mostly the market, moved toward the app's own view. */
  worth: number
  trend: number | null
  /** Set when the market has reacted to news the app's value doesn't include, so the market is used alone. */
  marketKnowsMore: boolean
}

export type Outlook = 'contending' | 'middle' | 'rebuilding'
export type Grade = 'strong' | 'average' | 'weak'

export interface TeamProfile {
  rosterId: number
  name: string
  manager: string
  assets: AssetKey[]
  /** Players holding an IR or taxi slot; they don't count against the roster limit. */
  parked: AssetKey[]
  strength: number
  strengthRank: number
  assetRank: number
  outlook: Outlook
  grades: Record<string, Grade>
  /** Position strength: typical points from the players who'd start there. */
  points: Record<string, number>
  /** Useful players who don't make the best lineup. */
  surplus: AssetKey[]
  trades: number | null
}

export interface TradeContext {
  format: Format
  me: number
  /** My stance if set, or one read from my roster. */
  stance: Stance
  stanceIsGuess: boolean
  slots: { label: string; eligible: string[] | null }[]
  rosterLimit: number
  replacement: Record<string, number>
  /** Best free agents by position. They fill gaps, so a trade gets no credit for a hole the waiver wire could plug. */
  fillers: Candidate[]
  assets: Record<AssetKey, Asset>
  teams: TeamProfile[]
  leagueTrades: number | null
}

export const pickAsset = (season: number, round: number, original: number): AssetKey => `pick:${season}-${round}-${original}`
const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF']
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`

/** The app's own model can miss context, so the market gets the larger say. A judgment call. */
const MARKET_SHARE = 0.6

export function lineupOf(ctx: Pick<TradeContext, 'slots' | 'assets' | 'fillers'>, keys: AssetKey[]) {
  const all: Candidate[] = [...ctx.fillers]
  for (const key of keys) {
    const a = ctx.assets[key]
    if (a?.kind === 'player') all.push({ id: key, positions: a.positions, points: a.typical })
  }
  // A player with as many better players at the same positions as there are slots for them can't start. Dropping those keeps the search fast.
  const seen = new Map<string, number>()
  const pool = all.sort((a, b) => b.points - a.points).filter((c) => {
    const group = c.positions.join('/')
    const count = seen.get(group) ?? 0
    seen.set(group, count + 1)
    return count < ctx.slots.filter((s) => s.eligible === null || c.positions.some((p) => s.eligible!.includes(p))).length
  })
  return optimize(ctx.slots, pool)
}

export interface ContextInput {
  league: League
  numbers: LeagueNumbers
  market: Market
  format: Format
  stance: Stance | undefined
  tradeCounts: Record<number, number> | null
}

export function buildTradeContext(input: ContextInput): TradeContext | null {
  const { league, numbers, market, format, tradeCounts } = input
  if (league.myRosterId === null) return null
  const label = (id: number) => { const t = league.teams.find((x) => x.rosterId === id); return t ? (t.teamName ?? t.manager) : 'unknown team' }
  const assets: Record<AssetKey, Asset> = {}

  for (const team of league.teams) {
    for (const id of team.players) {
      const n = numbers.players.get(id)
      const p = n?.player
      const app = n?.appIndex ?? null
      const value = n?.market ?? null
      // The app's long-term value reads past production. It can't see how bad an injury is or why a price collapsed.
      const marketKnowsMore = seriousInjury(p?.injury ?? null) || (value !== null && (n?.trend ?? 0) < -0.25 * value)
      assets[id] = {
        key: id, kind: 'player', name: p?.name ?? `Unknown player ${id}`, positions: p?.positions ?? [],
        detail: [p?.positions[0], p?.team ?? 'no team'].filter(Boolean).join(', '), age: p?.age ?? null, injury: p?.injury ?? null,
        typical: p?.team ? (n?.typical ?? 0) : 0, market: value, app,
        worth: value === null ? 0 : marketKnowsMore ? value : MARKET_SHARE * value + (1 - MARKET_SHARE) * (app ?? value * 0.5),
        trend: n?.trend ?? null, marketKnowsMore,
      }
    }
  }

  const picks = futurePicks(league, format === 'dynasty')
  const order = [...standings(league.teams)].reverse().map((r) => r.team.rosterId)
  // Standings say where next year's picks fall only once most games are played.
  const settled = league.week >= 11 || league.phase === 'playoffs' || league.phase === 'offseason'
  const nextDraft = (league.lastDraftedSeason ?? league.season - 1) + 1
  for (const [, list] of picks ?? []) {
    for (const p of list) {
      const place = order.indexOf(p.originalRosterId) / order.length
      const when = p.season === nextDraft && settled ? (place < 1 / 3 ? 'early' : place < 2 / 3 ? 'mid' : 'late') : null
      const key = pickAsset(p.season, p.round, p.originalRosterId)
      const value = (when ? market.values[`${p.season}-${p.round}-${when}`] : undefined) ?? market.values[`${p.season}-${p.round}`] ?? market.values[`${p.season}-${p.round}-mid`] ?? null
      assets[key] = {
        key, kind: 'pick', name: `${p.season} ${ordinal(p.round)}`, positions: [],
        detail: `${when ? `Likely ${when}, ` : ''}${label(p.originalRosterId)}'s pick`, age: null, injury: null, typical: 0,
        market: value, app: null, worth: value ?? 0, trend: null, marketKnowsMore: false,
      }
    }
  }

  const slots = league.settings.starters.map((s) => ({ label: s.label, eligible: s.eligible }))
  const owned = new Set(league.teams.flatMap((t) => t.players))
  const fillers: Candidate[] = POSITIONS.flatMap((pos) => [...numbers.players.values()]
    .filter((n) => !owned.has(n.player.id) && n.player.team && !isOut(n.player) && n.player.positions[0] === pos)
    .map((n) => ({ id: `free:${n.player.id}`, positions: n.player.positions, points: Math.min(n.typical, n.week?.points ?? 0) }))
    .sort((a, b) => b.points - a.points).slice(0, 2))
  const base = { slots, assets, fillers }
  const starting = POSITIONS.filter((p) => slots.some((s) => s.eligible?.includes(p)))
  const replacement = numbers.typicalReplacement
  const rough = league.teams.map((team) => {
    const keys = [...team.players, ...(picks?.get(team.rosterId) ?? []).map((p) => pickAsset(p.season, p.round, p.originalRosterId))]
    const lineup = lineupOf(base, keys)
    const used = new Set(lineup.slots.filter((x) => x !== null))
    const points = Object.fromEntries(starting.map((pos) => {
      const dedicated = slots.filter((s) => s.eligible?.length === 1 && s.eligible[0] === pos).length
      // Compare the same number of players on every team: dedicated starters, plus one for flexible slots.
      const flexible = slots.some((s) => (s.eligible?.length ?? 0) > 1 && s.eligible!.includes(pos)) ? 1 : 0
      const best = team.players.map((id) => assets[id]!).filter((a) => a.positions[0] === pos).map((a) => a.typical).sort((a, b) => b - a)
      return [pos, best.slice(0, dedicated + (pos === 'TE' ? 0 : flexible)).reduce((a, b) => a + b, 0)]
    }))
    return {
      team, keys, points, strength: lineup.points,
      total: keys.reduce((a, k) => a + (assets[k]?.market ?? 0), 0),
      surplus: team.players.filter((id) => !used.has(id) && assets[id]!.typical > (replacement[assets[id]!.positions[0] ?? ''] ?? Infinity) - 1)
        .sort((a, b) => assets[b]!.typical - assets[a]!.typical),
    }
  })
  const rank = (value: (r: (typeof rough)[number]) => number, r: (typeof rough)[number]) => 1 + rough.filter((x) => value(x) > value(r)).length
  const n = rough.length
  const place = new Map(standings(league.teams).map((r) => [r.team.rosterId, r.rank]))
  const teams = rough.map((r): TeamProfile => {
    const strengthRank = rank((x) => x.strength, r)
    // Roster strength counts double next to the record, since records carry luck.
    const form = settled ? (strengthRank * 2 + place.get(r.team.rosterId)!) / 3 : strengthRank
    const outlook: Outlook = format === 'redraft' ? 'contending' : form <= n * 0.4 ? 'contending' : form > n * 0.7 ? 'rebuilding' : 'middle'
    return {
      rosterId: r.team.rosterId, name: r.team.teamName ?? r.team.manager, manager: r.team.manager, assets: r.keys,
      parked: [...r.team.ir, ...r.team.taxi], strength: r.strength, strengthRank, assetRank: rank((x) => x.total, r), outlook,
      points: r.points, surplus: r.surplus,
      grades: Object.fromEntries(starting.map((pos) => { const k = rank((x) => x.points[pos]!, r); return [pos, k <= n / 3 ? 'strong' : k > (n * 2) / 3 ? 'weak' : 'average'] })),
      trades: tradeCounts ? (tradeCounts[r.team.rosterId] ?? 0) : null,
    }
  })
  const mine = teams.find((t) => t.rosterId === league.myRosterId)!
  const guess: Stance = format === 'redraft' ? 'win-now' : mine.outlook === 'rebuilding' ? 'rebuilding' : 'contending'
  return {
    format, me: league.myRosterId, stance: format === 'redraft' ? 'win-now' : (input.stance ?? guess), stanceIsGuess: format !== 'redraft' && !input.stance,
    slots, fillers, rosterLimit: slots.length + league.settings.bench, replacement, assets, teams,
    leagueTrades: tradeCounts ? Object.values(tradeCounts).reduce((a, b) => a + b, 0) / 2 : null,
  }
}

export type TradeWindow = { open: true } | { open: false; reason: string; reopens: boolean }

/** Whether the platform would accept a trade today. */
export function tradeWindow(league: League, format: Format): TradeWindow {
  if (!league.tradesAllowed) return { open: false, reason: 'The commissioner has turned trades off.', reopens: format !== 'redraft' }
  const deadline = league.settings.tradeDeadlineWeek
  if (league.phase === 'offseason' && format === 'redraft') return { open: false, reason: 'The season is over.', reopens: false }
  if (deadline && (league.phase === 'regular' || league.phase === 'playoffs') && league.week > deadline) {
    return { open: false, reason: `The trade deadline was week ${deadline}.`, reopens: format !== 'redraft' }
  }
  return { open: true }
}
