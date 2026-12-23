/** Platform-neutral league model. Adapters produce it; screens and calculations read only this. */

export type Format = 'redraft' | 'keeper' | 'dynasty'
export type Stance = 'win-now' | 'contending' | 'rebuilding'

export interface Player {
  id: string
  name: string
  /** Positions the player may fill, primary first. */
  positions: string[]
  team: string | null
  age: number | null
  birthDate: string | null
  yearsExp: number | null
  injury: string | null
  injuryPart: string | null
  /** Sleeper's own popularity ordering; lower is more relevant. */
  searchRank: number | null
  depthPosition: string | null
  depthOrder: number | null
  /** nflverse ID. Null means stats can't be joined to this player. */
  gsisId: string | null
  /** Overall NFL draft pick. Null means undrafted or unknown. */
  draftPick: number | null
  contract: { signed: number; years: number; perYear: number } | null
}

export type Slot = { code: string; label: string; eligible: string[] | null }

export interface ScoringRule {
  key: string
  label: string
  points: number
  understood: boolean
}

export interface WaiverRules {
  type: 'faab' | 'rolling' | 'reverse-standings' | 'unknown'
  budget: number | null
  minBid: number | null
}

export interface LeagueSettings {
  detectedFormat: Format | null
  teamCount: number
  starters: Slot[]
  bench: number
  ir: number
  taxi: number
  scoring: ScoringRule[]
  waivers: WaiverRules
  /** Null means the platform reports no deadline; undefined means it couldn't be read. */
  tradeDeadlineWeek: number | null | undefined
  playoffStartWeek: number | null
  playoffTeams: number | null
  playoffWeeks: number[] | null
  superflex: boolean
  /** Plain-language notes on anything unread or unsupported. Shown on screen. */
  gaps: string[]
}

export interface Team {
  rosterId: number
  ownerId: string | null
  manager: string
  teamName: string | null
  players: string[]
  ir: string[]
  taxi: string[]
  wins: number
  losses: number
  ties: number
  pointsFor: number
  pointsAgainst: number
  faabUsed: number | null
  waiverPosition: number | null
}

export interface TradedPick {
  season: number
  round: number
  originalRosterId: number
  ownerRosterId: number
}

export interface MatchupSide {
  rosterId: number
  points: number
  /** Player IDs in slot order; null marks an empty slot. */
  starters: (string | null)[]
  starterPoints: number[]
}

export interface Matchup {
  week: number
  mine: MatchupSide
  /** Null for a bye or when the platform lists no opponent. */
  opponent: MatchupSide | null
}

export interface LeagueSummary {
  id: string
  name: string
  season: number
  status: string
  previousId: string | null
}

export interface League extends LeagueSummary {
  settings: LeagueSettings
  teams: Team[]
  myRosterId: number | null
  tradedPicks: TradedPick[]
  /** Latest season whose draft is finished, if any. */
  lastDraftedSeason: number | null
  draftRounds: number | null
  matchup: Matchup | null
  /** False when the commissioner has turned trades off. */
  tradesAllowed: boolean
  week: number
  phase: 'preseason' | 'regular' | 'playoffs' | 'offseason'
}

export interface DraftPick {
  season: number
  round: number
  originalRosterId: number
}
