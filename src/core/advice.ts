import { isReserve, type Consistency } from './project.ts'
import type { LeagueNumbers, PlayerNumbers } from './numbers.ts'
import { optimize, type Candidate } from './optimizer.ts'
import type { League, Team } from './types.ts'

export type ClaimKind = 'Fact' | 'Projection' | 'Opinion'
export interface Claim { kind: ClaimKind; text: string }
export type Confidence = 'High' | 'Medium' | 'Low'

/** Every recommendation in the app has these parts. */
export interface Recommendation {
  move: string
  why: Claim[]
  upside: string
  downside: string
  confidence: Confidence
  /** What the confidence rests on, and what would change it. */
  confidenceNote: string
  helps: 'Win now' | 'Build value' | 'Both'
}

export type StartLabel = 'Safe floor' | 'High upside' | 'Risky'

/** A swap must project at least this much better to be worth recommending. Less is within the noise. */
export const MEANINGFUL = 1
const CLOSE = 2

export interface CloseCall { slot: string; starter: PlayerNumbers; bench: PlayerNumbers; gap: number; note: Claim }
export interface LineupPlan {
  slots: { label: string; id: string | null; locked: boolean }[]
  points: number
  currentPoints: number
  gain: number
  start: PlayerNumbers[]
  sit: PlayerNumbers[]
  recommendation: Recommendation | null
  closeCalls: CloseCall[]
  /** Healthy players stuck in an IR slot who would improve the lineup. */
  activate: { player: PlayerNumbers; gain: number }[]
  /** Players on NFL injured reserve taking up a bench spot. Moving one to an IR slot frees that spot. */
  stashable: PlayerNumbers[]
  forecast: Forecast | null
}
export interface Forecast { mine: number; theirs: number; winChance: number }

const r1 = (n: number) => n.toFixed(1)
const names = (list: PlayerNumbers[]) => list.map((n) => n.player.name).join(' and ')

export function startLabel(n: PlayerNumbers): StartLabel | null {
  const { week, consistency: c, player } = n
  if (week.status !== 'playing') return null
  if (player.injury || !c || (week.spread !== null && week.spread > Math.max(4, week.points * 0.4))) return 'Risky'
  if (c.low >= week.points * 0.7) return 'Safe floor'
  if (c.high >= week.points * 1.5) return 'High upside'
  return null
}

export function planLineup(league: League, numbers: LeagueNumbers, team: Team, now = Date.now()): LineupPlan | null {
  if (!league.matchup || !numbers.inSeason || team.rosterId !== league.matchup.mine.rosterId) return null
  const slots = league.settings.starters
  const current = slots.map((_, i) => league.matchup!.mine.starters[i] ?? null)
  const get = (id: string | null) => (id ? numbers.players.get(id) : undefined)
  const started = (id: string | null) => { const k = get(id)?.week.kickoff; return k !== null && k !== undefined && k <= now }

  const locked = new Map(current.flatMap((id, i) => (id && started(id) ? [[i, id] as const] : [])))
  const parked = new Set([...team.ir, ...team.taxi])
  const candidate = (n: PlayerNumbers): Candidate => ({ id: n.player.id, positions: n.player.positions, points: n.week.points, kickoff: n.week.kickoff })
  const usable = (n: PlayerNumbers | undefined): n is PlayerNumbers =>
    n !== undefined && (n.week.status === 'playing' || n.week.status === 'no-projection')
  const pool = team.players.filter((id) => !parked.has(id) && (!started(id) || current.includes(id))).map(get).filter(usable)
  const all = pool.map(candidate)
  for (const id of locked.values()) if (!all.some((c) => c.id === id)) { const n = get(id); if (n) all.push(candidate(n)) }

  // Current starters get a head start, so the plan never shuffles players for a fraction of a point.
  const edge = (list: Candidate[]) => list.map((c) => (current.includes(c.id) ? { ...c, points: c.points + MEANINGFUL } : c))
  const solve = (list: Candidate[]) => {
    const { slots: ids } = optimize(slots, edge(list), locked)
    return { slots: ids, points: ids.reduce((a, id) => a + (list.find((c) => c.id === id)?.points ?? 0), 0) }
  }
  const best = solve(all)
  const points = (id: string | null) => { const n = get(id); return n && usable(n) ? n.week.points : 0 }
  const currentPoints = current.reduce((a, id) => a + points(id), 0)
  const gain = best.points - currentPoints
  const start = best.slots.filter((id) => id && !current.includes(id)).map(get).filter((n) => n !== undefined)
  const sit = current.filter((id) => id && !best.slots.includes(id)).map(get).filter((n) => n !== undefined)
  const forecast = forecastMatchup(league, numbers, best.slots, now)

  const activate = team.ir.map(get).filter(usable).filter((n) => !started(n.player.id)).map((player) => ({
    player, gain: solve([...all, candidate(player)]).points - best.points,
  })).filter((a) => a.gain >= MEANINGFUL).sort((a, b) => b.gain - a.gain)

  const stashable = team.players.filter((id) => !parked.has(id)).map(get).filter((n) => n !== undefined).filter((n) => isReserve(n.player))

  return {
    stashable,
    slots: slots.map((s, i) => ({ label: s.label, id: best.slots[i] ?? null, locked: locked.has(i) })),
    points: best.points, currentPoints, gain, start, sit, activate, forecast,
    recommendation: gain >= MEANINGFUL && start.length ? describeChange(start, sit, gain) : null,
    closeCalls: closeCalls(league, numbers, best.slots, pool, locked, forecast, now),
  }
}

function describeChange(start: PlayerNumbers[], sit: PlayerNumbers[], gain: number): Recommendation {
  const why: Claim[] = [{ kind: 'Projection', text: `Adds ${r1(gain)} points to your lineup this week.` }]
  for (const n of sit) if (n.week.status !== 'playing') why.push({ kind: 'Fact', text: statusText(n) })
  for (const n of [...start, ...sit.filter((x) => x.week.status === 'playing')]) why.push({ kind: 'Projection', text: sourceText(n) })

  const total = (list: PlayerNumbers[], pick: (n: PlayerNumbers) => number | null) => {
    const v = list.map((n) => (n.week.status === 'playing' ? pick(n) : 0))
    return v.includes(null) ? null : (v as number[]).reduce((a, b) => a + b, 0)
  }
  const outside = [total(start, (n) => n.week.outside), total(sit, (n) => n.week.outside)] as const
  const own = [total(start, (n) => n.week.own), total(sit, (n) => n.week.own)] as const
  const known = [outside, own].filter((x): x is readonly [number, number] => x[0] !== null && x[1] !== null)
  const agree = known.length === 2 && known.every(([a, b]) => a > b)
  for (const n of start) {
    if (n.consistency && n.week.points > n.consistency.high) why.push({ kind: 'Opinion', text: `${n.player.name}'s projection is above most of this season's games, so it depends on a bigger role than usual.` })
  }
  const doubt = [...start, ...sit].filter((n) => n.player.injury === 'Questionable')
  const forced = sit.every((n) => n.week.status !== 'playing')
  const stretch = start.some((n) => n.consistency && n.week.points > n.consistency.high)
  const confidence: Confidence = start.some((n) => n.player.injury) ? 'Low' : forced || (agree && gain >= 3 && !stretch) ? 'High' : agree ? 'Medium' : 'Low'
  const reason = forced ? (sit.length ? 'The player you would sit is not expected to play.' : 'This fills an empty slot.')
    : known.length < 2 ? 'Only one projection source covers these players.'
    : agree ? 'Both projection sources favor this change.' : 'The two projection sources disagree.'
  const range = (word: string, pick: (c: Consistency) => number) => start.map((n) =>
    n.consistency ? `${n.player.name}: ${r1(pick(n.consistency))} or ${word}.` : `${n.player.name}: too few games this season to judge.`).join(' ')
  return {
    move: sit.length ? `Start ${names(start)} over ${names(sit)}` : `Start ${names(start)} in your empty ${start.length > 1 ? 'slots' : 'slot'}`,
    why: why.slice(0, 5),
    upside: `Best one in five games. ${range('more', (c) => c.high)}`,
    downside: `Worst one in four games. ${range('less', (c) => c.low)}`,
    confidence,
    confidenceNote: `${reason} ${doubt.length ? `${names(doubt)} ${doubt.length > 1 ? 'are' : 'is'} questionable, so check again before kickoff.` : 'A new injury report would change this.'}`,
    helps: 'Win now',
  }
}

export function statusText(n: PlayerNumbers): string {
  const { player, week } = n
  if (week.status === 'bye') return `${player.name} has a bye in week ${week.week}.`
  if (week.status === 'out') return `${player.name} is listed as ${player.injury} by Sleeper.`
  if (week.status === 'no-team') return `${player.name} has no NFL team.`
  return `${player.name} has no projection for week ${week.week}.`
}

export function sourceText(n: PlayerNumbers): string {
  const { outside, own, points } = n.week
  const parts = [outside !== null ? `Sleeper ${r1(outside)}` : null, own !== null ? `the app's estimate ${r1(own)}` : null].filter(Boolean)
  return `${n.player.name}: ${r1(points)} combined (${parts.join(', ') || 'no source'}).`
}

function closeCalls(
  league: League, numbers: LeagueNumbers, lineup: (string | null)[], pool: PlayerNumbers[],
  locked: ReadonlyMap<number, string>, forecast: Forecast | null, now: number,
): CloseCall[] {
  const bench = pool.filter((n) => !lineup.includes(n.player.id) && (n.week.kickoff ?? 0) > now)
  const calls = lineup.flatMap((id, i): CloseCall[] => {
    const starter = id ? numbers.players.get(id) : undefined
    const slot = league.settings.starters[i]!
    if (!starter || locked.has(i)) return []
    const option = bench.filter((b) => b.player.positions.some((p) => slot.eligible?.includes(p))).sort((a, b) => b.week.points - a.week.points)[0]
    if (!option) return []
    const gap = starter.week.points - option.week.points
    return gap < CLOSE ? [{ slot: slot.label, starter, bench: option, gap, note: lean(starter, option, forecast) }] : []
  })
  const seen = new Set<string>()
  return calls.sort((a, b) => a.gap - b.gap).filter((c) => !seen.has(c.bench.player.id) && seen.add(c.bench.player.id)).slice(0, 3)
}

/** Favorites want a steady score; underdogs need a big one. */
function lean(starter: PlayerNumbers, bench: PlayerNumbers, forecast: Forecast | null): Claim {
  const [a, b] = [starter.consistency, bench.consistency]
  const keep: Claim = { kind: 'Opinion', text: `Nearly a coin flip. Stay with ${starter.player.name}, who projects slightly higher.` }
  if (!a || !b || !forecast) return keep
  if (forecast.winChance >= 0.6 && b.low > a.low + 1) return { kind: 'Opinion', text: `You're favored, so a safe score matters more. ${bench.player.name} has the better floor (${r1(b.low)} to ${r1(a.low)}) and is a fair swap.` }
  if (forecast.winChance <= 0.4 && b.high > a.high + 1) return { kind: 'Opinion', text: `You're the underdog, so a big game matters more. ${bench.player.name} has the higher ceiling (${r1(b.high)} to ${r1(a.high)}) and is a fair swap.` }
  return keep
}

const GAME_LENGTH = 3.5 * 3_600_000

/** Win chance from projected totals and each player's week-to-week swing. An estimate, not a promise. */
export function forecastMatchup(league: League, numbers: LeagueNumbers, mine: (string | null)[], now = Date.now()): Forecast | null {
  const m = league.matchup
  if (!m?.opponent) return null
  const total = (ids: (string | null)[], starters: (string | null)[], scored: number[]) => {
    let points = 0, variance = 0
    for (const id of ids) {
      const n = id ? numbers.players.get(id) : undefined
      if (!n) continue
      const actual = scored[starters.indexOf(id)] ?? 0
      const elapsed = n.week.kickoff === null ? 0 : Math.min(1, Math.max(0, (now - n.week.kickoff) / GAME_LENGTH))
      points += actual + n.week.points * (1 - elapsed)
      const sd = n.week.status === 'playing' ? Math.max(n.consistency?.sd ?? 0, n.week.points * 0.45, 3) : 0
      variance += sd * sd * (1 - elapsed)
    }
    return { points, variance }
  }
  const a = total(mine, m.mine.starters, m.mine.starterPoints)
  const b = total(m.opponent.starters, m.opponent.starters, m.opponent.starterPoints)
  const sd = Math.sqrt(a.variance + b.variance)
  const gap = a.points - b.points
  return { mine: a.points, theirs: b.points, winChance: sd === 0 ? (gap > 0 ? 1 : gap < 0 ? 0 : 0.5) : normal(gap / sd) }
}

/** Standard normal distribution, Abramowitz and Stegun 26.2.17. */
function normal(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return z >= 0 ? 1 - tail : tail
}
