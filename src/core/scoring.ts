import type { ScoringRule } from './types.ts'

/** Stat totals keyed by the league host's scoring names, so any line can be scored under any league's rules. */
export type StatLine = Record<string, number>

/** The stats the app keeps from nflverse, in file order. */
export const STAT_KEYS = [
  'pass_yd', 'pass_td', 'pass_int', 'pass_2pt', 'rush_yd', 'rush_td', 'rush_2pt',
  'rec', 'rec_yd', 'rec_td', 'rec_2pt', 'fum', 'fum_lost', 'st_td',
] as const
export type StatKey = (typeof STAT_KEYS)[number]

export const toLine = (values: number[]): StatLine => Object.fromEntries(STAT_KEYS.map((k, i) => [k, values[i] ?? 0]))

export function score(line: StatLine, rules: ScoringRule[], position: string): number {
  let total = 0
  for (const { key, points } of rules) {
    const bonus = /^bonus_rec_(rb|wr|te)$/.exec(key)
    if (bonus) total += bonus[1] === position.toLowerCase() ? points * (line.rec ?? 0) : 0
    else total += points * (line[key] ?? 0)
  }
  return total
}
