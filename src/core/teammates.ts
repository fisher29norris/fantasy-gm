import type { Skill } from './estimate.ts'
import type { StatLine } from './scoring.ts'

/**
 * Moves carries and targets between teammates when someone is newly out or newly back.
 * It compares who is available now with who was available in a player's own past games,
 * so work he already took over in those games isn't counted twice.
 */

/** Tuned on 2023 to 2025 with scripts/research/improve.ts; 2026 tested the result. */
export const SHIFT = {
  /** Share of freed work that is passed on: carries among backs, targets at the same position, targets elsewhere. */
  carries: 0.6, same: 0.4, cross: 0.6,
  /** Added to every workload before splitting, so backups get a fair part of it. */
  even: 3,
}

export interface Work {
  /** Expected carries and targets in a game he plays. */
  carries: number
  targets: number
  /** The same, as used in his base projection. */
  baseCarries: number
  baseTargets: number
  /** Work teammates usually did in his past games with this team. Null when he has none this season. */
  then: { carries: number; same: number; cross: number } | null
}

interface Group { carries: number; targets: number; count: number }
export type Crew = Partial<Record<Skill, Group>>

/** Totals the usual work of everyone available for one team in one week. */
export function crewOf(available: { position: Skill; work: Work }[]): Crew {
  const crew: Crew = {}
  for (const { position, work } of available) {
    const g = (crew[position] ??= { carries: 0, targets: 0, count: 0 })
    g.carries += work.carries; g.targets += work.targets; g.count++
  }
  return crew
}

/** The base projection after teammates' absences and returns. `crew` must include the player himself. */
export function shiftWork(line: StatLine, position: Skill, work: Work, crew: Crew): StatLine {
  if (!work.then || position === 'QB') return line
  const mine = crew[position] ?? { carries: work.carries, targets: work.targets, count: 1 }
  let targets = 0, count = 0
  for (const g of Object.values(crew)) { targets += g.targets; count += g.count }
  const part = (own: number, total: number, people: number) => (own + SHIFT.even) / (total + SHIFT.even * people)
  const freedSame = work.then.same - (mine.targets - work.targets)
  const freedCross = work.then.cross - (targets - mine.targets)
  const moreTargets = SHIFT.same * freedSame * part(work.targets, mine.targets, mine.count) + SHIFT.cross * freedCross * part(work.targets, targets, count)
  const moreCarries = position === 'RB'
    ? SHIFT.carries * (work.then.carries - (mine.carries - work.carries)) * part(work.carries, mine.carries, mine.count)
    : 0
  const scale = (base: number, more: number) => (base > 0 ? Math.max(0, 1 + more / base) : 1)
  const run = scale(work.baseCarries, moreCarries)
  const pass = scale(work.baseTargets, moreTargets)
  return Object.fromEntries(Object.entries(line).map(([k, v]) =>
    [k, k === 'rush_yd' || k === 'rush_td' ? v * run : k === 'rec' || k === 'rec_yd' || k === 'rec_td' ? v * pass : v]))
}

/** Compact form for the data file. */
export const packWork = (w: Work): number[] =>
  [w.carries, w.targets, w.baseCarries, w.baseTargets, ...(w.then ? [w.then.carries, w.then.same, w.then.cross] : [])].map((x) => Math.round(x * 1000) / 1000)
export const unpackWork = ([carries, targets, baseCarries, baseTargets, c, s, x]: number[]): Work => ({
  carries: carries!, targets: targets!, baseCarries: baseCarries!, baseTargets: baseTargets!,
  then: c === undefined ? null : { carries: c, same: s!, cross: x! },
})
