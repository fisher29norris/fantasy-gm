import type { StatLine } from '../core/scoring.ts'

/** Weekly projections from Sleeper, which gets them from RotoWire. The endpoint is undocumented and may change. */
export interface WeekProjections {
  week: number
  /** When the provider last changed them. */
  updatedAt: number | null
  players: Record<string, StatLine>
}

interface RawRow { player_id: string; last_modified: number | null; stats: Record<string, number> }

/** Provider extras that no league scores. Dropping them keeps the saved copy small. */
const SKIP = /^(adp_|pos_adp|pts_(ppr|half_ppr|std|idp)$|idp_|cmp_pct|gp$|pr$|rec_(0_4|5_9|10_19|20_29|30_39|fd|tgt)$|rush_(att|fd)$|pass_(att|cmp|inc|fd)$)/

export function parseProjections(rows: RawRow[], week: number): WeekProjections {
  const players: Record<string, StatLine> = {}
  let updatedAt: number | null = null
  for (const r of rows) {
    // Players without a projection still come back, holding only draft positions.
    if (!('pts_ppr' in r.stats) && !('pts_std' in r.stats)) continue
    players[r.player_id] = Object.fromEntries(Object.entries(r.stats).filter(([k, v]) => v !== 0 && !SKIP.test(k)))
    updatedAt = Math.max(updatedAt ?? 0, r.last_modified ?? 0) || null
  }
  return { week, updatedAt, players }
}

export async function fetchProjections(season: number, week: number): Promise<WeekProjections> {
  const query = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map((p) => `position[]=${p}`).join('&')
  const res = await fetch(`https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&${query}`, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`Sleeper projections returned ${res.status}`)
  const parsed = parseProjections((await res.json()) as RawRow[], week)
  if (Object.keys(parsed.players).length === 0) throw new Error(`Sleeper has no projections for week ${week}.`)
  return parsed
}
