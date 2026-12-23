import type { Team } from './types.ts'

export interface StandingRow { rank: number; team: Team }

export const winPct = (t: Team) => {
  const games = t.wins + t.losses + t.ties
  return games === 0 ? 0 : (t.wins + t.ties / 2) / games
}

/** Record first, then points for. Head-to-head and division tiebreakers aren't modeled. */
export function standings(teams: Team[]): StandingRow[] {
  return [...teams]
    .sort((a, b) => winPct(b) - winPct(a) || b.pointsFor - a.pointsFor || a.rosterId - b.rosterId)
    .map((team, i) => ({ rank: i + 1, team }))
}
