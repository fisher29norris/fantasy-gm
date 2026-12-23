import { applyMatchup, isSkill, NEUTRAL, type Skill } from './estimate.ts'
import { score, toLine, type StatLine } from './scoring.ts'
import { crewOf, shiftWork, unpackWork, type Crew, type Work } from './teammates.ts'
import type { Player, ScoringRule } from './types.ts'

/** Share of the app's own estimate in the combined number. Chosen on 2025 results; see scripts/research/backtest.ts. */
export const OWN_SHARE = 0.4
/** Players on injured reserve must miss at least four games. Sleeper doesn't say when they went on, so this is cautious. */
const RESERVE_WEEKS = 4

export interface Game { week: number; home: string; away: string; kickoff: string }

export interface SeasonData {
  season: number
  week: number
  games: Game[]
  results: Record<string, number[][]>
  last: Record<string, number[]>
  base: Record<string, number[]>
  matchups: Record<string, [number, number]>
  work?: Record<string, number[]>
  practice?: string[]
}
/** Outside projections by week, then player ID. */
export type OutsideProjections = ReadonlyMap<number, Record<string, StatLine>>

export type Status = 'playing' | 'bye' | 'out' | 'no-team' | 'no-projection'

export interface Projection {
  week: number
  status: Status
  points: number
  outside: number | null
  own: number | null
  /** Part of `own` that comes from teammates being newly out or back. */
  teammates: number
  /** Gap between the two sources; null when only one exists. */
  spread: number | null
  opponent: string | null
  home: boolean
  kickoff: number | null
}

const RESERVE = new Set(['IR', 'PUP', 'NFI'])
/** Doubtful players rarely play, so they're treated as out. */
const OUT = new Set(['Out', 'Doubtful', 'Sus', 'NA', 'DNR', 'COV'])

export const isReserve = (p: Player) => p.injury !== null && RESERVE.has(p.injury)
export const willMiss = (p: Player, weeksAhead: number) =>
  p.injury !== null && ((RESERVE.has(p.injury) && weeksAhead < RESERVE_WEEKS) || (OUT.has(p.injury) && weeksAhead === 0))

export class Projector {
  private games = new Map<string, Game>()
  private data: SeasonData
  private outside: OutsideProjections
  private rules: ScoringRule[]
  private currentWeek: number
  private work = new Map<string, Work>()
  private squads = new Map<string, { player: Player; position: Skill; work: Work }[]>()
  private crews = new Map<string, Crew>()

  /** Pass every NFL player, not one league's, so teammates' injuries can be counted. Without them that step is skipped. */
  constructor(data: SeasonData, outside: OutsideProjections, rules: ScoringRule[], currentWeek: number, players: Iterable<Player> = []) {
    this.data = data
    this.outside = outside
    this.rules = rules
    this.currentWeek = currentWeek
    for (const g of data.games) { this.games.set(`${g.home}-${g.week}`, g); this.games.set(`${g.away}-${g.week}`, g) }
    const practice = new Set(data.practice)
    for (const player of players) {
      const row = player.gsisId ? data.work?.[player.gsisId] : undefined
      const position = player.positions[0]
      if (!row || !player.team || !isSkill(position)) continue
      const work = unpackWork(row)
      if (practice.has(player.gsisId!)) continue
      this.work.set(player.id, work)
      const squad = this.squads.get(player.team)
      if (squad) squad.push({ player, position, work }); else this.squads.set(player.team, [{ player, position, work }])
    }
  }

  private crew(team: string, week: number): Crew {
    const key = `${team}-${week}`
    let crew = this.crews.get(key)
    if (!crew) this.crews.set(key, (crew = crewOf((this.squads.get(team) ?? []).filter((x) => !willMiss(x.player, week - this.currentWeek)))))
    return crew
  }

  game = (team: string | null, week: number) => (team ? this.games.get(`${team}-${week}`) : undefined)

  project(p: Player, week: number): Projection {
    const g = this.game(p.team, week)
    const empty: Projection = {
      week, status: 'no-team', points: 0, outside: null, own: null, teammates: 0, spread: null,
      opponent: g ? (g.home === p.team ? g.away : g.home) : null, home: g?.home === p.team, kickoff: g ? Date.parse(g.kickoff) : null,
    }
    if (!p.team) return empty
    if (!g) return { ...empty, status: 'bye' }
    const position = p.positions[0] ?? ''
    const theirs = this.outside.get(week)?.[p.id]
    const outside = theirs ? score(theirs, this.rules, position) : null
    const base = p.gsisId ? this.data.base[p.gsisId] : undefined
    let own: number | null = null
    let teammates = 0
    // With the week's outside projections loaded, a player missing from them isn't expected to play.
    if (base && isSkill(position) && (theirs || !this.outside.has(week))) {
      const m = this.data.matchups[`${position}-${p.team}-${week}`]
      const points = (line: StatLine) => score(applyMatchup(line, m ? { yards: m[0], touchdowns: m[1] } : NEUTRAL), this.rules, position)
      const line = toLine(base)
      own = points(line)
      const work = this.work.get(p.id)
      // A player who is out himself keeps his usual workload, since he isn't part of the available group.
      if (work && !willMiss(p, week - this.currentWeek)) {
        const shifted = points(shiftWork(line, position, work, this.crew(p.team, week)))
        teammates = shifted - own
        own = shifted
      }
    }
    const both = outside !== null && own !== null
    const points = both ? outside * (1 - OWN_SHARE) + own! * OWN_SHARE : (outside ?? own)
    const detail = { ...empty, outside, own, teammates, spread: both ? Math.abs(outside - own!) : null }
    if (willMiss(p, week - this.currentWeek)) return { ...detail, status: 'out' }
    if (points === null) return { ...detail, status: 'no-projection' }
    return { ...detail, status: 'playing', points }
  }

  /** This season's actual scores under the league's rules, oldest first. */
  results(p: Player): { week: number; points: number }[] {
    const rows = p.gsisId ? this.data.results[p.gsisId] : undefined
    return (rows ?? []).map(([week, ...values]) => ({ week: week!, points: score(toLine(values), this.rules, p.positions[0] ?? '') })).sort((a, b) => a.week - b.week)
  }

  /** Last season's games and points per game under this league's rules. */
  lastSeason(p: Player): { games: number; perGame: number } | null {
    const row = p.gsisId ? this.data.last[p.gsisId] : undefined
    return row ? { games: row[0]!, perGame: score(toLine(row.slice(1)), this.rules, p.positions[0] ?? '') } : null
  }
}

export interface Consistency { games: number; mean: number; low: number; high: number; sd: number }
export const MIN_GAMES = 4

/** Low and high are the 25th and 80th percentile games. Null with fewer than four games. */
export function consistency(results: { points: number }[]): Consistency | null {
  if (results.length < MIN_GAMES) return null
  const v = results.map((r) => r.points).sort((a, b) => a - b)
  const at = (q: number) => {
    const i = q * (v.length - 1)
    const lo = Math.floor(i)
    return v[lo]! + (v[Math.min(lo + 1, v.length - 1)]! - v[lo]!) * (i - lo)
  }
  const mean = v.reduce((a, b) => a + b, 0) / v.length
  return { games: v.length, mean, low: at(0.25), high: at(0.8), sd: Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / v.length) }
}
