import type { Stance } from '../types.ts'
import data from './curves.json' with { type: 'json' }

/**
 * Multi-year value: how many points above replacement a player is expected to add in each of the next four seasons.
 * The weights come from what similar players went on to do (scripts/calibrate.ts), not from hand-set opinions.
 */

export type CurveKey = 'QB' | 'QB_SF' | 'RB' | 'WR' | 'TE'
export const YEARS = 4
const curves: { trainedOn: string; weights: Record<CurveKey, number[][]> } = data
export const TRAINED_ON = curves.trainedOn

export interface DynastyInput {
  /** Points per game minus the league's replacement level for the position. Negative is fine. */
  perGameOverReplacement: number
  gamesPlayed: number
  /** Age at the end of this season. */
  age: number
  /** Completed NFL seasons, counting this one. A rookie is 1. */
  seasons: number
  /** Overall draft pick; null if undrafted. */
  draftPick: number | null
}

/** Weight of a game from last season next to one from this season. Chosen with scripts/research/calibrate.ts. */
const LAST_SEASON = 0.5

/** Points per game across two seasons, so one hot or cold year doesn't decide a player's whole value. */
export function blendSeasons(
  now: { games: number; perGame: number } | null, last: { games: number; perGame: number } | null, share = LAST_SEASON,
): number | null {
  const a = now?.games ?? 0, b = (last?.games ?? 0) * share
  return a + b === 0 ? null : (a * (now?.perGame ?? 0) + b * (last?.perGame ?? 0)) / (a + b)
}

/** Draft position on a 0 to 1 scale, falling quickly after the first round. */
const draftScore = (pick: number | null) => (pick === null ? 0 : Math.exp(-(pick - 1) / 45))

const PRIME: Record<CurveKey, number> = { QB: 33, QB_SF: 33, RB: 26, WR: 28, TE: 29 }

export function features(x: DynastyInput, key: CurveKey): number[] {
  const good = Math.max(0, x.perGameOverReplacement)
  const poor = Math.min(0, x.perGameOverReplacement)
  const old = Math.max(0, x.age - PRIME[key])
  const young = Math.max(0, 25 - x.age)
  const early = x.seasons <= 1 ? 1 : x.seasons === 2 ? 0.6 : x.seasons === 3 ? 0.25 : 0
  return [1, good, poor, good * old, old, good * young, draftScore(x.draftPick) * early, early, Math.min(x.gamesPlayed, 17) / 17]
}

/** Expected points above replacement in each of the next four seasons. */
export function futureYears(x: DynastyInput, key: CurveKey): number[] {
  const f = features(x, key)
  return curves.weights[key].map((w) => Math.max(0, w.reduce((a, c, i) => a + c * f[i]!, 0)))
}

/** What next year is worth compared with this one. Rebuilders wait more patiently. */
export const PATIENCE: Record<Stance | 'neutral', number> = { 'win-now': 0.7, contending: 0.75, neutral: 0.85, rebuilding: 0.95 }

export const longTermValue = (years: number[], stance: Stance | undefined) =>
  years.reduce((a, v, i) => a + v * PATIENCE[stance ?? 'neutral'] ** i, 0)
