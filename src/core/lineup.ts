import type { PlayerIndex } from './players.ts'
import type { League, Player } from './types.ts'

/** Statuses that mean a player is not expected to play. */
const OUT = new Set(['Out', 'IR', 'PUP', 'Sus', 'NA', 'DNR', 'COV'])
/** Questionable tags are routine; these aren't. */
export const seriousInjury = (injury: string | null) => injury !== null && !/^(questionable|probable|na)$/i.test(injury)

export const isOut = (p: Player) => p.injury !== null && OUT.has(p.injury)

export interface LineupIssue { slot: string; kind: 'empty' | 'out' | 'no-team'; player: Player | null }

/** Plain facts about the lineup set on the platform. This is not advice on who to start. */
export function lineupIssues(league: League, players: PlayerIndex): LineupIssue[] {
  if (!league.matchup) return []
  return league.matchup.mine.starters.flatMap((id, i): LineupIssue[] => {
    const slot = league.settings.starters[i]?.label ?? 'Starter'
    if (id === null) return [{ slot, kind: 'empty', player: null }]
    const player = players.get(id)
    if (!player) return []
    if (isOut(player)) return [{ slot, kind: 'out', player }]
    if (player.team === null) return [{ slot, kind: 'no-team', player }]
    return []
  })
}
