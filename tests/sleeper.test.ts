import { describe, expect, it } from 'vitest'
import { createSleeper, currentLeagues, parseMatchup, parsePhase, parseTeam, type Fetcher } from '../src/platforms/sleeper/index.ts'
import { parseSettings } from '../src/platforms/sleeper/settings.ts'
import { rawLeague, rawRoster, state } from './fixtures.ts'

const settingsWith = (change: Record<string, unknown>) => parseSettings(rawLeague({ settings: { ...rawLeague().settings, ...change } }))

describe('league settings', () => {
  it('reads a dynasty superflex league with nothing missing', () => {
    const s = parseSettings(rawLeague())
    expect(s).toMatchObject({ detectedFormat: 'dynasty', superflex: true, bench: 2, ir: 2, taxi: 3, tradeDeadlineWeek: 11, playoffWeeks: [15, 16, 17], gaps: [] })
    expect(s.waivers).toEqual({ type: 'faab', budget: 100, minBid: 0 })
  })
  it('cleans float noise and drops rules worth nothing', () => {
    expect(parseSettings(rawLeague()).scoring.map((r) => [r.key, r.points])).toEqual([['rec', 0.7], ['pass_yd', 0.04], ['pass_td', 5]])
  })
  it('detects redraft, keeper and a single-quarterback league', () => {
    expect(settingsWith({ type: 0 }).detectedFormat).toBe('redraft')
    expect(settingsWith({ type: 1 }).detectedFormat).toBe('keeper')
    expect(parseSettings(rawLeague({ roster_positions: ['QB', 'FLEX', 'BN'] })).superflex).toBe(false)
    expect(parseSettings(rawLeague({ roster_positions: ['QB', 'QB', 'BN'] })).superflex).toBe(true)
  })
  it('treats week 99 as no deadline, and a missing deadline as unread', () => {
    expect(settingsWith({ trade_deadline: 99 }).tradeDeadlineWeek).toBeNull()
    const s = settingsWith({ trade_deadline: undefined })
    expect(s.tradeDeadlineWeek).toBeUndefined()
    expect(s.gaps.join()).toContain('Trade deadline')
  })
  it('reports anything it does not understand instead of assuming', () => {
    const s = parseSettings(rawLeague({ roster_positions: ['QB', 'IDP_FLEX'], scoring_settings: { mystery_bonus: 3 }, settings: { best_ball: 1 } }))
    const text = s.gaps.join(' ')
    for (const part of ['IDP_FLEX', 'mystery_bonus', 'format', 'Waiver type', 'Playoff weeks', 'Best ball']) expect(text).toContain(part)
    expect(s.detectedFormat).toBeNull()
  })
  it('handles longer playoff rounds', () => {
    expect(settingsWith({ playoff_round_type: 1, playoff_teams: 4 }).playoffWeeks).toEqual([15, 16, 17])
    expect(settingsWith({ playoff_round_type: 2, playoff_teams: 4, playoff_week_start: 14 }).playoffWeeks).toEqual([14, 15, 16, 17])
  })
})

describe('season rollover', () => {
  const l = (id: string, previousId: string | null) => ({ id, name: id, season: 2026, status: '', previousId })
  it('keeps an old league only until it is renewed', () => {
    expect(currentLeagues([l('new', 'old')], [l('old', null), l('waiting', null)]).map((x) => x.id)).toEqual(['new', 'waiting'])
  })
  it('finds the phase', () => {
    const league = { id: '1', name: '', season: 2026, status: 'in_season', previousId: null }
    expect(parsePhase(state(), league, 15)).toBe('regular')
    expect(parsePhase(state({ week: 16 }), league, 15)).toBe('playoffs')
    expect(parsePhase(state({ season_type: 'off' }), league, 15)).toBe('offseason')
    expect(parsePhase(state({ season: '2027' }), league, 15)).toBe('offseason')
    expect(parsePhase(state(), { ...league, status: 'pre_draft' }, 15)).toBe('preseason')
  })
})

describe('teams and matchups', () => {
  it('joins decimal points and names teams without managers', () => {
    const t = parseTeam(rawRoster(1, { owner_id: null, settings: { wins: 3, fpts: 120, fpts_decimal: 6 } }), new Map())
    expect(t.pointsFor).toBeCloseTo(120.06)
    expect(t.manager).toBe('No manager')
  })
  it('marks empty slots and finds the opponent', () => {
    const row = (roster_id: number, matchup_id: number | null) => ({ roster_id, matchup_id, points: 10, starters: ['9', '0'], starters_points: [10, 0] })
    const m = parseMatchup([row(1, 4), row(2, 5), row(3, 4)], 1, 5)
    expect(m?.mine.starters).toEqual(['9', null])
    expect(m?.opponent?.rosterId).toBe(3)
    expect(parseMatchup([row(1, null), row(2, null)], 1, 5)?.opponent).toBeNull()
  })
})

describe('loading a league', () => {
  const routes: Record<string, unknown> = {
    '/state/nfl': state(),
    '/league/L1': rawLeague(),
    '/league/L1/rosters': [rawRoster(1), rawRoster(2, { co_owners: ['me'] })],
    '/league/L1/users': [{ user_id: 'u1', display_name: 'One', metadata: { team_name: 'Aces' } }],
    '/league/L1/traded_picks': [{ season: '2027', round: 1, roster_id: 1, owner_id: 2 }],
    '/league/L1/drafts': [{ season: '2026', status: 'complete', type: 'linear', settings: {} }],
    '/league/L1/matchups/5': [],
  }
  const get: Fetcher = async <T>(path: string) => {
    if (!(path in routes)) throw new Error(`Unexpected request ${path}`)
    return routes[path] as T
  }
  it('assembles the league and finds a co-managed team', async () => {
    const league = await createSleeper(get).league('L1', 'me')
    expect(league).toMatchObject({ name: 'Test League', myRosterId: 2, lastDraftedSeason: 2026, draftRounds: 2, phase: 'regular', matchup: null })
    expect(league.teams[0]).toMatchObject({ manager: 'One', teamName: 'Aces' })
    expect(league.tradedPicks).toEqual([{ season: 2027, round: 1, originalRosterId: 1, ownerRosterId: 2 }])
  })
})
