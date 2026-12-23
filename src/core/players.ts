import type { League, Player } from './types.ts'

export type PlayerIndex = ReadonlyMap<string, Player>

export const rosteredIds = (league: League) => new Set(league.teams.flatMap((t) => t.players))

/** Positions that can fill at least one starting slot in this league. */
export function usablePositions(league: League): Set<string> {
  return new Set(league.settings.starters.flatMap((s) => s.eligible ?? []))
}

export interface FreeAgentQuery { position?: string; text?: string; trending?: ReadonlyMap<string, number> }

export function freeAgents(league: League, players: PlayerIndex, q: FreeAgentQuery = {}): Player[] {
  const taken = rosteredIds(league)
  const usable = usablePositions(league)
  const text = normalize(q.text ?? '')
  const adds = (p: Player) => q.trending?.get(p.id) ?? 0
  return [...players.values()]
    .filter((p) => !taken.has(p.id))
    .filter((p) => p.positions.some((pos) => usable.has(pos)))
    .filter((p) => !q.position || p.positions.includes(q.position))
    // Sleeper still lists retired players as active, so those without a team show only when searched for or in demand.
    .filter((p) => (text ? normalize(p.name).includes(text) : p.team !== null || adds(p) > 0))
    .sort((a, b) => adds(b) - adds(a) || (a.searchRank ?? Infinity) - (b.searchRank ?? Infinity) || a.name.localeCompare(b.name))
}

export const normalize = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

export interface UnmatchedPlayer {
  id: string
  player: Player | null
  reason: 'missing-from-file' | 'no-stats-id'
}

/** Rostered players the app can't fully identify. Team defenses have no player ID, so they're skipped. */
export function unmatched(leagues: League[], players: PlayerIndex): UnmatchedPlayer[] {
  const ids = new Set(leagues.flatMap((l) => l.teams.flatMap((t) => t.players)))
  const out: UnmatchedPlayer[] = []
  for (const id of ids) {
    const player = players.get(id) ?? null
    if (!player) out.push({ id, player, reason: 'missing-from-file' })
    else if (!player.gsisId && player.positions[0] !== 'DEF') out.push({ id, player, reason: 'no-stats-id' })
  }
  return out.sort((a, b) => (a.player?.name ?? a.id).localeCompare(b.player?.name ?? b.id))
}
