import type { DraftPick, League } from './types.ts'

/** Sleeper lets leagues trade picks for the next three drafts. */
export const FUTURE_SEASONS = 3

/** Future picks by current owner, or null when the league doesn't carry picks forward. */
export function futurePicks(league: League, isDynasty: boolean): Map<number, DraftPick[]> | null {
  const firstSeason = league.lastDraftedSeason !== null && league.lastDraftedSeason >= league.season
    ? league.lastDraftedSeason + 1
    : league.season
  const future = league.tradedPicks.filter((p) => p.season >= firstSeason)
  if (!isDynasty && future.length === 0) return null
  if (league.draftRounds === null) return null

  const owner = new Map(future.map((p) => [`${p.season}-${p.round}-${p.originalRosterId}`, p.ownerRosterId]))
  const result = new Map<number, DraftPick[]>(league.teams.map((t) => [t.rosterId, []]))
  for (let season = firstSeason; season < firstSeason + FUTURE_SEASONS; season++) {
    for (let round = 1; round <= league.draftRounds; round++) {
      for (const team of league.teams) {
        const owned = owner.get(`${season}-${round}-${team.rosterId}`) ?? team.rosterId
        result.get(owned)?.push({ season, round, originalRosterId: team.rosterId })
      }
    }
  }
  return result
}
