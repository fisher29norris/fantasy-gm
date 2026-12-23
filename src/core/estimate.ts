import type { StatLine } from './scoring.ts'

/**
 * The app's own projection: recent usage, shrunk efficiency, opponent and betting lines.
 * It exists so projections never depend on a single provider, and is always labeled as the app's estimate.
 */

export type Skill = 'QB' | 'RB' | 'WR' | 'TE'
export const SKILL: readonly Skill[] = ['QB', 'RB', 'WR', 'TE']
export const isSkill = (p: string | undefined): p is Skill => SKILL.includes(p as Skill)

/** One player's game. */
export interface GameLine {
  season: number
  week: number
  team: string
  opponent: string
  attempts: number
  carries: number
  targets: number
  stats: StatLine
}

export interface Params {
  /** Games until a past game counts half as much. */
  halfLife: number
  /** Extra discount on last season's games. */
  lastSeason: number
  /** Typical games blended in, which steadies players with little history. */
  priorGames: number
  /** Games of average play blended into each defense's record. */
  opponentPrior: number
  /** How strongly the betting-line points forecast moves touchdowns and yards. */
  tdPower: number
  yardPower: number
}
/** Tuned on the 2024 and 2025 seasons with scripts/backtest.ts. The 2026 season was left out so it could test the result. */
export const PARAMS: Params = { halfLife: 8, lastSeason: 0.4, priorGames: 0.5, opponentPrior: 40, tdPower: 0.5, yardPower: 0.3 }

const RATES = {
  pass_yd: ['attempts', 200], pass_td: ['attempts', 350], pass_int: ['attempts', 500],
  rush_yd: ['carries', 100], rush_td: ['carries', 120],
  rec: ['targets', 40], rec_yd: ['targets', 60], rec_td: ['targets', 120],
} as const
type RateKey = keyof typeof RATES
type Volume = 'attempts' | 'carries' | 'targets'
const VOLUMES: Volume[] = ['attempts', 'carries', 'targets']
const RARE = ['pass_2pt', 'rush_2pt', 'rec_2pt', 'fum', 'fum_lost', 'st_td'] as const

export interface Norms { rates: Record<RateKey, number>; volume: Record<Volume, number>; rare: Record<string, number> }

const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0)

/** Position averages. Volume uses the middle game, so stars don't lift everyone's starting point. */
export function norms(games: GameLine[]): Norms {
  const rates = {} as Norms['rates']
  for (const [key, [volume]] of Object.entries(RATES) as [RateKey, readonly [Volume, number]][]) {
    rates[key] = sum(games, (g) => g.stats[key] ?? 0) / Math.max(1, sum(games, (g) => g[volume]))
  }
  const middle = (f: (g: GameLine) => number) => games.map(f).sort((a, b) => a - b)[Math.floor(games.length / 2)] ?? 0
  return {
    rates,
    volume: Object.fromEntries(VOLUMES.map((v) => [v, middle((g) => g[v])])) as Record<Volume, number>,
    rare: Object.fromEntries(RARE.map((k) => [k, sum(games, (g) => g.stats[k] ?? 0) / Math.max(1, games.length)])),
  }
}

/** Recent games, newest first, with how much each one counts. */
export function weigh<G extends GameLine>(history: G[], season: number, p: Params = PARAMS): { g: G; w: number }[] {
  return [...history].sort((a, b) => b.season - a.season || b.week - a.week).slice(0, 24)
    .map((g, i) => ({ g, w: 0.5 ** (i / p.halfLife) * (g.season < season ? p.lastSeason : 1) }))
}

/** Expected attempts, carries and targets, blended with `priorGames` typical games. */
export function usualVolume(weighted: { g: GameLine; w: number }[], n: Norms, priorGames: number): Record<Volume, number> {
  const total = sum(weighted, (x) => x.w)
  return Object.fromEntries(VOLUMES.map((v) =>
    [v, (sum(weighted, (x) => x.w * x.g[v]) + priorGames * n.volume[v]) / (total + priorGames)])) as Record<Volume, number>
}

/** Expected stats for an average game, from games already played. */
export function baseLine(history: GameLine[], n: Norms, season: number, p: Params = PARAMS): StatLine | null {
  if (history.length === 0) return null
  const weighted = weigh(history, season, p)
  const recent = weighted.map((x) => x.g)
  const volume = usualVolume(weighted, n, p.priorGames)
  const line: StatLine = {}
  for (const [key, [v, prior]] of Object.entries(RATES) as [RateKey, readonly [Volume, number]][]) {
    const rate = (sum(recent, (g) => g.stats[key] ?? 0) + prior * n.rates[key]) / (sum(recent, (g) => g[v]) + prior)
    line[key] = volume[v] * rate
  }
  for (const k of RARE) line[k] = n.rare[k] ?? 0
  return line
}

export interface Matchup { yards: number; touchdowns: number }
export const NEUTRAL: Matchup = { yards: 1, touchdowns: 1 }

export function applyMatchup(line: StatLine, m: Matchup): StatLine {
  return Object.fromEntries(Object.entries(line).map(([k, v]) =>
    [k, k.endsWith('_td') ? v * m.touchdowns : k.endsWith('_yd') || k === 'rec' ? v * m.yards : v]))
}

/** How much a defense gives up to a position, relative to average and pulled toward it. */
export function opponentFactor(allowed: number[], average: number, prior = PARAMS.opponentPrior): number {
  if (average <= 0) return 1
  return (sum(allowed, (x) => x) + prior * average) / ((allowed.length + prior) * average)
}

/** Points a team is expected to score. nflverse spreads are positive when the home team is favored. */
export const impliedPoints = (total: number, homeSpread: number, home: boolean) => total / 2 + (home ? homeSpread : -homeSpread) / 2

export function matchupFor(opponent: number, impliedRatio: number | null, p: Params = PARAMS): Matchup {
  const r = impliedRatio ?? 1
  return { yards: opponent * r ** p.yardPower, touchdowns: opponent * r ** p.tdPower }
}
