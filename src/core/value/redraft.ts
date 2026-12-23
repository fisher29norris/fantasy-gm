import type { Projection } from '../project.ts'

/** Fantasy playoff weeks count half again as much, because that's when a title is won. This is a judgment call. */
export const PLAYOFF_WEIGHT = 1.5

/** Points above replacement over the rest of the fantasy season. Later seasons count for nothing. */
export function restOfSeasonValue(projections: Projection[], replacement: number, playoffWeeks: readonly number[]): number {
  return projections.reduce((total, p) =>
    total + (p.status === 'playing' ? Math.max(0, p.points - replacement) : 0) * (playoffWeeks.includes(p.week) ? PLAYOFF_WEIGHT : 1), 0)
}
