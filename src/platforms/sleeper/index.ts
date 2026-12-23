import type { League, LeagueSummary, Matchup, MatchupSide, Team, TradedPick } from '../../core/types.ts'
import type { Platform } from '../types.ts'
import { parseSettings, type RawLeagueSettings } from './settings.ts'

const API = 'https://api.sleeper.app/v1'

export type Fetcher = <T>(path: string) => Promise<T>

export const fetchSleeper: Fetcher = async <T>(path: string): Promise<T> => {
  // Without no-cache, the browser can replay an old response and the app would call it fresh.
  const res = await fetch(API + path, { cache: 'no-cache', signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Sleeper returned ${res.status}`)
  return (await res.json()) as T
}

export interface RawLeague extends RawLeagueSettings {
  league_id: string
  name: string
  season: string
  status: string
  previous_league_id: string | null
}
export interface RawRoster {
  roster_id: number
  owner_id: string | null
  co_owners: string[] | null
  players: string[] | null
  reserve: string[] | null
  taxi: string[] | null
  settings: Record<string, number | undefined>
}
export interface RawUser { user_id: string; display_name: string; metadata?: { team_name?: string } | null }
export interface RawMatchup { roster_id: number; matchup_id: number | null; points: number | null; starters: string[] | null; starters_points: number[] | null }
export interface RawPick { season: string; round: number; roster_id: number; owner_id: number }
export interface RawDraft { season: string; status: string; type: string; settings: { rounds?: number } }
export interface RawState { season: string; league_season: string; previous_season: string; season_type: string; week: number; display_week: number }

const summary = (l: RawLeague): LeagueSummary => ({
  id: l.league_id, name: l.name.trim(), season: Number(l.season), status: l.status,
  previousId: l.previous_league_id && l.previous_league_id !== '0' ? l.previous_league_id : null,
})

/** Keeps last season's league until its renewal exists, so nothing disappears between seasons. */
export function currentLeagues(current: LeagueSummary[], previous: LeagueSummary[]): LeagueSummary[] {
  const renewed = new Set(current.map((l) => l.previousId))
  return [...current, ...previous.filter((l) => !renewed.has(l.id))]
}

const points = (whole?: number, decimal?: number) => (whole ?? 0) + (decimal ?? 0) / 100

export function parseTeam(r: RawRoster, users: Map<string, RawUser>): Team {
  const user = r.owner_id ? users.get(r.owner_id) : undefined
  const s = r.settings
  return {
    rosterId: r.roster_id,
    ownerId: r.owner_id,
    manager: user?.display_name ?? (r.owner_id ? 'Unknown manager' : 'No manager'),
    teamName: user?.metadata?.team_name?.trim() || null,
    players: r.players ?? [],
    ir: r.reserve ?? [],
    taxi: r.taxi ?? [],
    wins: s.wins ?? 0, losses: s.losses ?? 0, ties: s.ties ?? 0,
    pointsFor: points(s.fpts, s.fpts_decimal),
    pointsAgainst: points(s.fpts_against, s.fpts_against_decimal),
    faabUsed: s.waiver_budget_used ?? null,
    waiverPosition: s.waiver_position ?? null,
  }
}

const side = (m: RawMatchup): MatchupSide => ({
  rosterId: m.roster_id,
  points: m.points ?? 0,
  // Sleeper writes an empty slot as "0".
  starters: (m.starters ?? []).map((id) => (id === '0' || id === '' ? null : id)),
  starterPoints: m.starters_points ?? [],
})

export function parseMatchup(raw: RawMatchup[], rosterId: number | null, week: number): Matchup | null {
  const mine = raw.find((m) => m.roster_id === rosterId)
  if (!mine) return null
  const opponent = mine.matchup_id === null ? undefined
    : raw.find((m) => m.matchup_id === mine.matchup_id && m.roster_id !== rosterId)
  return { week, mine: side(mine), opponent: opponent ? side(opponent) : null }
}

export function parsePhase(state: RawState, league: LeagueSummary, playoffStart: number | null): League['phase'] {
  if (league.season < Number(state.season) || league.status === 'complete') return 'offseason'
  if (state.season_type === 'post' || state.season_type === 'off') return 'offseason'
  if (state.season_type === 'pre' || league.status === 'pre_draft' || league.status === 'drafting') return 'preseason'
  return playoffStart !== null && state.week >= playoffStart ? 'playoffs' : 'regular'
}

export function createSleeper(get: Fetcher = fetchSleeper): Platform {
  return {
    name: 'Sleeper',

    async findUser(username) {
      const user = await get<{ user_id: string; display_name: string } | null>(`/user/${encodeURIComponent(username)}`)
      return user ? { id: user.user_id, name: user.display_name } : null
    },

    async leagues(userId) {
      const state = await get<RawState>('/state/nfl')
      const load = async (season: string) =>
        ((await get<RawLeague[] | null>(`/user/${userId}/leagues/nfl/${season}`)) ?? []).map(summary)
      const [current, previous] = await Promise.all([load(state.league_season), load(String(Number(state.league_season) - 1))])
      return currentLeagues(current, previous)
    },

    async league(id, userId) {
      const [state, raw, rosters, users, picks, drafts] = await Promise.all([
        get<RawState>('/state/nfl'),
        get<RawLeague>(`/league/${id}`),
        get<RawRoster[]>(`/league/${id}/rosters`),
        get<RawUser[]>(`/league/${id}/users`),
        get<RawPick[] | null>(`/league/${id}/traded_picks`),
        get<RawDraft[] | null>(`/league/${id}/drafts`),
      ])
      const info = summary(raw)
      const settings = parseSettings(raw)
      const phase = parsePhase(state, info, settings.playoffStartWeek)
      const mine = rosters.find((r) => r.owner_id === userId) ?? rosters.find((r) => r.co_owners?.includes(userId))
      const week = Math.max(1, state.display_week || state.week)
      const matchup = phase === 'regular' || phase === 'playoffs'
        ? parseMatchup((await get<RawMatchup[] | null>(`/league/${id}/matchups/${week}`)) ?? [], mine?.roster_id ?? null, week)
        : null
      const byId = new Map(users.map((u) => [u.user_id, u]))
      const drafted = (drafts ?? []).filter((d) => d.status === 'complete').map((d) => Number(d.season))
      const rounds = raw.settings.draft_rounds
      return {
        ...info,
        settings,
        teams: rosters.map((r) => parseTeam(r, byId)),
        myRosterId: mine?.roster_id ?? null,
        tradedPicks: (picks ?? []).map((p): TradedPick => ({
          season: Number(p.season), round: p.round, originalRosterId: p.roster_id, ownerRosterId: p.owner_id,
        })),
        lastDraftedSeason: drafted.length ? Math.max(...drafted) : null,
        draftRounds: typeof rounds === 'number' && rounds > 0 ? rounds : null,
        matchup,
        tradesAllowed: raw.settings.disable_trades !== 1,
        week,
        phase,
      }
    },

    async tradeCounts(id) {
      const state = await get<RawState>('/state/nfl')
      const last = Math.min(18, Math.max(1, state.week))
      const weeks = await Promise.all(Array.from({ length: last }, (_, i) =>
        get<{ type: string; status: string; roster_ids: number[] }[] | null>(`/league/${id}/transactions/${i + 1}`)))
      const counts: Record<number, number> = {}
      for (const t of weeks.flatMap((w) => w ?? [])) {
        if (t.type === 'trade' && t.status === 'complete') for (const r of t.roster_ids) counts[r] = (counts[r] ?? 0) + 1
      }
      return counts
    },

    async trendingAdds() {
      const rows = await get<{ player_id: string; count: number }[]>('/players/nfl/trending/add?lookback_hours=24&limit=200')
      return new Map(rows.map((r) => [r.player_id, r.count]))
    },
  }
}
