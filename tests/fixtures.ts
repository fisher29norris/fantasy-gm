import type { Player } from '../src/core/types.ts'
import type { RawLeague, RawRoster, RawState } from '../src/platforms/sleeper/index.ts'

export const player = (id: string, change: Partial<Player> = {}): Player => ({
  id, name: `Player ${id}`, positions: ['WR'], team: 'KC', age: 25, birthDate: '2001-06-01', yearsExp: 3, injury: null, injuryPart: null,
  searchRank: 100, depthPosition: null, depthOrder: null, gsisId: '00-0000001',
  draftPick: null, contract: null, ...change,
})

export const rawLeague = (change: Partial<RawLeague> = {}): RawLeague => ({
  league_id: 'L1', name: ' Test League ', season: '2026', status: 'in_season', previous_league_id: null, total_rosters: 3,
  roster_positions: ['QB', 'RB', 'WR', 'FLEX', 'SUPER_FLEX', 'BN', 'BN'],
  scoring_settings: { rec: 0.7, pass_yd: 0.03999999910593033, pass_td: 5, bonus_rec_te: 0 },
  settings: { type: 2, trade_deadline: 11, playoff_week_start: 15, playoff_teams: 6, playoff_round_type: 0, waiver_type: 2, waiver_budget: 100, waiver_bid_min: 0, reserve_slots: 2, taxi_slots: 3, draft_rounds: 2 },
  ...change,
})

export const rawRoster = (id: number, change: Partial<RawRoster> = {}): RawRoster => ({
  roster_id: id, owner_id: `u${id}`, co_owners: null, players: [], reserve: null, taxi: null,
  settings: { wins: 0, losses: 0, ties: 0, fpts: 0 }, ...change,
})

export const state = (change: Partial<RawState> = {}): RawState => ({
  season: '2026', league_season: '2026', previous_season: '2025', season_type: 'regular', week: 5, display_week: 5, ...change,
})
