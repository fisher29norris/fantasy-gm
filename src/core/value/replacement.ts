import type { LeagueSettings } from '../types.ts'

export interface Rated { positions: string[]; points: number }

/**
 * Points a freely available starter-level player provides at each position. Every team fills its lineup from the
 * best players, narrow slots first; replacement is the average of the next three left at each position.
 */
export function replacementLevels(settings: LeagueSettings, players: Rated[]): Record<string, number> {
  const pool = [...players].sort((a, b) => b.points - a.points)
  const used = new Set<Rated>()
  const slots = settings.starters.filter((s) => s.eligible).sort((a, b) => a.eligible!.length - b.eligible!.length)
  for (const slot of slots) {
    let left = settings.teamCount
    for (const p of pool) {
      if (left === 0) break
      if (used.has(p) || !p.positions.some((x) => slot.eligible!.includes(x))) continue
      used.add(p)
      left--
    }
  }
  const levels: Record<string, number> = {}
  for (const position of new Set(slots.flatMap((s) => s.eligible!))) {
    const next = pool.filter((p) => !used.has(p) && p.positions[0] === position).slice(0, 3)
    levels[position] = next.length ? next.reduce((a, p) => a + p.points, 0) / next.length : 0
  }
  return levels
}
