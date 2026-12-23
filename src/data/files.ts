import type { Player } from '../core/types.ts'

/** Shapes of the files that scripts/build-data.ts publishes and the app downloads. */

export interface SourceInfo { name: string; url: string; updatedAt: string | null; detail: string }

export interface DataMeta {
  generatedAt: string
  sources: SourceInfo[]
  players: { total: number; withStatsId: number; conflicts: { id: string; name: string }[] }
}

export interface PlayersFile { generatedAt: string; players: Player[] }

/** This season's results and the app's own projection inputs. */
export interface SeasonFile {
  generatedAt: string
  season: number
  /** First week without final stats when the file was built. */
  week: number
  games: { week: number; home: string; away: string; kickoff: string }[]
  /** By nflverse ID: one row per game played, as [week, ...stats in STAT_KEYS order]. */
  results: Record<string, number[][]>
  /** By nflverse ID: last season, as [games, ...average stats in STAT_KEYS order]. */
  last: Record<string, number[]>
  /** By nflverse ID: expected stats in an average game, in STAT_KEYS order. */
  base: Record<string, number[]>
  /** By position-team-week: [yards factor, touchdown factor] from opponent and betting lines. */
  matchups: Record<string, [number, number]>
  /** By nflverse ID: usual workload and what teammates did alongside, from `packWork`. Missing in copies saved before it existed. */
  work?: Record<string, number[]>
  /** nflverse IDs on a practice squad, who aren't counted as available teammates. */
  practice?: string[]
}
