import type { League, LeagueSummary } from '../core/types.ts'

export interface PlatformUser { id: string; name: string }

/** Everything the app needs from a league host. Add ESPN or Yahoo by implementing this. */
export interface Platform {
  name: string
  findUser(username: string): Promise<PlatformUser | null>
  leagues(userId: string): Promise<LeagueSummary[]>
  league(id: string, userId: string): Promise<League>
  /** Completed trades this season, by roster ID. */
  tradeCounts(leagueId: string): Promise<Record<number, number>>
  /** Adds across the platform over the past 24 hours, by player ID. */
  trendingAdds(): Promise<Map<string, number>>
}
