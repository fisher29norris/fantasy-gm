import type { Format, LeagueSettings, ScoringRule, Slot, WaiverRules } from '../../core/types.ts'

const FLEX: Record<string, { label: string; eligible: string[] }> = {
  QB: { label: 'QB', eligible: ['QB'] },
  RB: { label: 'RB', eligible: ['RB'] },
  WR: { label: 'WR', eligible: ['WR'] },
  TE: { label: 'TE', eligible: ['TE'] },
  K: { label: 'K', eligible: ['K'] },
  DEF: { label: 'DEF', eligible: ['DEF'] },
  FLEX: { label: 'Flex', eligible: ['RB', 'WR', 'TE'] },
  SUPER_FLEX: { label: 'Superflex', eligible: ['QB', 'RB', 'WR', 'TE'] },
  REC_FLEX: { label: 'WR/TE flex', eligible: ['WR', 'TE'] },
  WRRB_FLEX: { label: 'RB/WR flex', eligible: ['RB', 'WR'] },
}

const SCORING: Record<string, string> = {
  pass_yd: 'Passing yard', pass_td: 'Passing TD', pass_int: 'Interception thrown', pass_2pt: 'Passing 2-pt',
  rush_yd: 'Rushing yard', rush_td: 'Rushing TD', rush_2pt: 'Rushing 2-pt',
  rec: 'Reception', rec_yd: 'Receiving yard', rec_td: 'Receiving TD', rec_2pt: 'Receiving 2-pt',
  bonus_rec_te: 'Extra per TE reception', bonus_rec_rb: 'Extra per RB reception', bonus_rec_wr: 'Extra per WR reception',
  fum: 'Fumble', fum_lost: 'Fumble lost', fum_rec_td: 'Fumble recovery TD',
  st_td: 'Special teams TD', st_ff: 'Special teams forced fumble', st_fum_rec: 'Special teams fumble recovery',
  fgm_0_19: 'Field goal 0-19', fgm_20_29: 'Field goal 20-29', fgm_30_39: 'Field goal 30-39',
  fgm_40_49: 'Field goal 40-49', fgm_50p: 'Field goal 50+', fgmiss: 'Missed field goal',
  xpm: 'Extra point', xpmiss: 'Missed extra point',
  sack: 'DEF sack', int: 'DEF interception', ff: 'DEF forced fumble', fum_rec: 'DEF fumble recovery',
  safe: 'DEF safety', blk_kick: 'DEF blocked kick', def_td: 'DEF TD', def_st_td: 'DEF special teams TD',
  def_st_ff: 'DEF special teams forced fumble', def_st_fum_rec: 'DEF special teams fumble recovery',
  pts_allow_0: 'DEF allows 0', pts_allow_1_6: 'DEF allows 1-6', pts_allow_7_13: 'DEF allows 7-13',
  pts_allow_14_20: 'DEF allows 14-20', pts_allow_21_27: 'DEF allows 21-27',
  pts_allow_28_34: 'DEF allows 28-34', pts_allow_35p: 'DEF allows 35+',
}

const FORMATS: Record<number, Format> = { 0: 'redraft', 1: 'keeper', 2: 'dynasty' }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const list = (items: string[]) => [...new Set(items)].join(', ')

export interface RawLeagueSettings {
  settings: Record<string, unknown>
  scoring_settings: Record<string, number>
  roster_positions: string[]
  total_rosters: number
}

export function parseSettings(raw: RawLeagueSettings): LeagueSettings {
  const s = raw.settings
  const gaps: string[] = []

  const starters: Slot[] = raw.roster_positions
    .filter((code) => code !== 'BN' && code !== 'IR' && code !== 'TAXI')
    .map((code) => ({ code, label: FLEX[code]?.label ?? code, eligible: FLEX[code]?.eligible ?? null }))
  const unknownSlots = starters.filter((x) => x.eligible === null).map((x) => x.code)
  if (unknownSlots.length) gaps.push(`Lineup slots not supported: ${list(unknownSlots)}.`)

  const scoring: ScoringRule[] = Object.entries(raw.scoring_settings)
    .filter(([, points]) => points !== 0)
    // Sleeper stores some values as 32-bit floats, such as 0.03999999910593033.
    .map(([key, points]) => ({ key, points: Math.round(points * 1e4) / 1e4, label: SCORING[key] ?? key, understood: key in SCORING }))
  const unknownScoring = scoring.filter((r) => !r.understood).map((r) => r.key)
  if (unknownScoring.length) gaps.push(`Scoring rules not supported: ${list(unknownScoring)}.`)

  const detectedFormat = FORMATS[num(s.type) ?? -1] ?? null
  if (!detectedFormat) gaps.push('League format could not be read. Set it below.')

  const waivers = parseWaivers(s)
  if (waivers.type === 'unknown') gaps.push('Waiver type could not be read.')

  const deadline = num(s.trade_deadline)
  if (deadline === null) gaps.push('Trade deadline could not be read.')

  const playoffStartWeek = num(s.playoff_week_start) || null
  const playoffTeams = num(s.playoff_teams)
  const playoffWeeks = parsePlayoffWeeks(playoffStartWeek, playoffTeams, num(s.playoff_round_type))
  if (!playoffWeeks) gaps.push('Playoff weeks could not be read.')

  if (s.best_ball === 1) gaps.push('Best ball is not supported. Lineup advice will not apply.')
  if (s.league_average_match === 1) gaps.push('Weekly games against the league average are counted in records but not modeled.')

  return {
    detectedFormat,
    teamCount: raw.total_rosters,
    starters,
    bench: raw.roster_positions.filter((c) => c === 'BN').length,
    ir: num(s.reserve_slots) ?? 0,
    taxi: num(s.taxi_slots) ?? 0,
    scoring,
    waivers,
    // Sleeper stores "no deadline" as week 99.
    tradeDeadlineWeek: deadline === null ? undefined : deadline > 18 ? null : deadline,
    playoffStartWeek,
    playoffTeams,
    playoffWeeks,
    superflex: starters.filter((x) => x.eligible?.includes('QB')).length > 1,
    gaps,
  }
}

function parseWaivers(s: Record<string, unknown>): WaiverRules {
  const type = ({ 0: 'rolling', 1: 'reverse-standings', 2: 'faab' } as const)[num(s.waiver_type) ?? -1] ?? 'unknown'
  return { type, budget: type === 'faab' ? num(s.waiver_budget) : null, minBid: type === 'faab' ? num(s.waiver_bid_min) : null }
}

/** roundType: 0 = one week each, 1 = two-week final, 2 = two weeks each. */
function parsePlayoffWeeks(start: number | null, teams: number | null, roundType: number | null): number[] | null {
  if (!start || !teams || teams < 2 || roundType === null || roundType > 2) return null
  const rounds = Math.ceil(Math.log2(teams))
  const weeks = roundType === 2 ? rounds * 2 : roundType === 1 ? rounds + 1 : rounds
  return Array.from({ length: weeks }, (_, i) => start + i)
}
