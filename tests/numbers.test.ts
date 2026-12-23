import { describe, expect, it } from 'vitest'
import { forecastMatchup, planLineup } from '../src/core/advice.ts'
import { baseLine, impliedPoints, norms, opponentFactor, type GameLine } from '../src/core/estimate.ts'
import { combineMarkets, leagueNumbers, type NumbersInput } from '../src/core/numbers.ts'
import { optimize } from '../src/core/optimizer.ts'
import { consistency, OWN_SHARE, Projector, type SeasonData } from '../src/core/project.ts'
import { score, STAT_KEYS, type StatLine } from '../src/core/scoring.ts'
import type { League, Player, ScoringRule } from '../src/core/types.ts'
import { blendSeasons, futureYears, longTermValue } from '../src/core/value/dynasty.ts'
import { restOfSeasonValue } from '../src/core/value/redraft.ts'
import { replacementLevels } from '../src/core/value/replacement.ts'
import { parseTeam } from '../src/platforms/sleeper/index.ts'
import { parseSettings } from '../src/platforms/sleeper/settings.ts'
import { fantasyCalcParts, mix, parseDynastyDealer, parseFantasyCalc, pickKey } from '../src/sources/market.ts'
import { parseProjections } from '../src/sources/projections.ts'
import { GLOSSARY, GUIDE } from '../src/ui/glossary.ts'
import { priceOpinion, valueRanks } from '../src/core/ranks.ts'
import type { PlayerNumbers } from '../src/core/numbers.ts'
import { player, rawLeague, rawRoster } from './fixtures.ts'

const rules = (r: Record<string, number>): ScoringRule[] => Object.entries(r).map(([key, points]) => ({ key, points, label: key, understood: true }))

describe('scoring', () => {
  it('applies league rules, with position bonuses only where they belong', () => {
    const r = rules({ rec: 0.5, rec_yd: 0.1, rec_td: 6, bonus_rec_te: 1, fum_lost: -2 })
    const line = { rec: 6, rec_yd: 80, rec_td: 1, fum_lost: 1, bonus_rec_te: 6 }
    expect(score(line, r, 'WR')).toBeCloseTo(15)
    expect(score(line, r, 'TE')).toBeCloseTo(21)
  })
})

const QB = ['QB'], RB = ['RB'], WR = ['WR'], TE = ['TE'], FLEX = ['RB', 'WR', 'TE'], SF = ['QB', 'RB', 'WR', 'TE']
const slot = (eligible: string[] | null) => ({ eligible })
const c = (id: string, positions: string[], points: number, kickoff = 0) => ({ id, positions, points, kickoff })

describe('lineup optimizer', () => {
  it('starts a second quarterback in superflex only when that scores more', () => {
    const slots = [QB, RB, SF].map(slot)
    expect(optimize(slots, [c('q1', QB, 20), c('q2', QB, 15), c('r1', RB, 12), c('r2', RB, 14)]).slots).toEqual(['q1', 'r2', 'q2'])
    expect(optimize(slots, [c('q1', QB, 20), c('q2', QB, 9), c('r1', RB, 12), c('r2', RB, 14)]).points).toBe(46)
  })
  it('solves cases where taking the best player first goes wrong', () => {
    // Greedy puts the multi-position star at RB and leaves WR empty.
    const got = optimize([RB, WR].map(slot), [c('both', ['RB', 'WR'], 20), c('rb', RB, 15)])
    expect(got).toEqual({ slots: ['rb', 'both'], points: 35 })
  })
  it('matches brute force on random rosters', () => {
    let seed = 7
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const slots = [QB, RB, WR, FLEX, SF].map(slot)
    for (let t = 0; t < 60; t++) {
      const pool = Array.from({ length: 7 }, (_, i) => c(`p${i}`, [QB, RB, WR, TE, ['RB', 'WR']][Math.floor(rand() * 5)]!, Math.round(rand() * 200) / 10))
      const brute = (i: number, used: Set<string>): [number, number] => {
        if (i === slots.length) return [0, 0]
        let best = brute(i + 1, used)
        for (const p of pool) {
          if (used.has(p.id) || !p.positions.some((x) => slots[i]!.eligible!.includes(x))) continue
          const [n, v] = brute(i + 1, new Set([...used, p.id]))
          if (n + 1 > best[0] || (n + 1 === best[0] && v + p.points > best[1])) best = [n + 1, v + p.points]
        }
        return best
      }
      expect(optimize(slots, pool).points).toBeCloseTo(brute(0, new Set())[1], 6)
    }
  })
  it('keeps locked slots, and never moves a locked player elsewhere', () => {
    const got = optimize([RB, FLEX].map(slot), [c('low', RB, 2), c('a', RB, 10), c('b', RB, 9)], new Map([[0, 'low']]))
    expect(got.slots).toEqual(['low', 'a'])
  })
  it('leaves a slot empty only when nobody fits, and ignores unsupported slots', () => {
    expect(optimize([TE, WR].map(slot), [c('w', WR, -1)]).slots).toEqual([null, 'w'])
    expect(optimize([slot(null)], [c('w', WR, 5)]).slots).toEqual([null])
  })
  it('puts the later kickoff in the flexible slot', () => {
    expect(optimize([FLEX, RB].map(slot), [c('early', RB, 10, 1), c('late', RB, 10, 2)]).slots).toEqual(['late', 'early'])
  })
})

const stat = (line: StatLine) => STAT_KEYS.map((k) => line[k] ?? 0)
const KICK = '2026-10-11T17:00:00.000Z'
const season = (change: Partial<SeasonData> = {}): SeasonData => ({
  season: 2026, week: 5, games: [{ week: 5, home: 'KC', away: 'BUF', kickoff: KICK }, { week: 6, home: 'KC', away: 'DEN', kickoff: '2026-10-18T17:00:00.000Z' }],
  results: {}, last: {}, base: {}, matchups: {}, ...change,
})
const REC = rules({ rec_yd: 0.1 })

describe('projections', () => {
  const base = { '00-0000001': stat({ rec_yd: 100 }) }
  const outside = new Map([[5, { a: { rec_yd: 50 } }]])
  it('combines both sources and shows the gap', () => {
    const p = new Projector(season({ base }), outside, REC, 5).project(player('a'), 5)
    expect(p).toMatchObject({ status: 'playing', outside: 5, own: 10, spread: 5, opponent: 'BUF', home: true })
    expect(p.points).toBeCloseTo(5 * (1 - OWN_SHARE) + 10 * OWN_SHARE)
  })
  it('falls back to its own estimate when the outside source is down', () => {
    expect(new Projector(season({ base }), new Map(), REC, 5).project(player('a'), 5)).toMatchObject({ status: 'playing', outside: null, points: 10 })
  })
  it('does not project a player the outside source left out', () => {
    expect(new Projector(season({ base }), outside, REC, 5).project(player('b'), 5).status).toBe('no-projection')
  })
  it('handles byes, injuries and players without a team', () => {
    const p = new Projector(season({ base }), outside, REC, 5)
    expect(p.project(player('a', { team: 'DEN' }), 5).status).toBe('bye')
    expect(p.project(player('a', { injury: 'Out' }), 5)).toMatchObject({ status: 'out', points: 0, outside: 5 })
    expect(p.project(player('a', { injury: 'Out' }), 6).status).toBe('playing')
    expect(p.project(player('a', { injury: 'IR' }), 6).status).toBe('out')
    expect(p.project(player('a', { injury: 'Questionable' }), 5).status).toBe('playing')
    expect(p.project(player('a', { team: null }), 5).status).toBe('no-team')
  })
  it('drops placeholder rows and unused fields from the outside source', () => {
    const w = parseProjections([{ player_id: '1', last_modified: 9, stats: { pts_ppr: 5, rec_yd: 50, adp_dd_ppr: 3, rec_0_4: 1, fum: 0 } }, { player_id: '2', last_modified: 9, stats: { adp_dd_ppr: 1000 } }], 5)
    expect(w).toEqual({ week: 5, updatedAt: 9, players: { 1: { rec_yd: 50 } } })
  })
  it('needs four games to judge consistency', () => {
    expect(consistency([1, 2, 3].map((points) => ({ points })))).toBeNull()
    expect(consistency([0, 10, 20, 30].map((points) => ({ points })))).toMatchObject({ mean: 15, low: 7.5 })
  })
})

describe("the app's own estimate", () => {
  const game = (week: number, targets: number, yards: number): GameLine => ({ season: 2026, week, team: 'KC', opponent: 'BUF', attempts: 0, carries: 0, targets, stats: { rec: targets / 2, rec_yd: yards } })
  it('leans on recent usage and steadies fluky efficiency', () => {
    const n = norms([game(1, 6, 48), game(2, 6, 48)])
    const rising = baseLine([game(1, 2, 16), game(2, 10, 80)], n, 2026)!
    const falling = baseLine([game(1, 10, 80), game(2, 2, 16)], n, 2026)!
    expect(rising.rec_yd!).toBeGreaterThan(falling.rec_yd!)
    expect(baseLine([game(1, 6, 300)], n, 2026)!.rec_yd!).toBeLessThan(150)
    expect(baseLine([], n, 2026)).toBeNull()
  })
  it('reads spreads from the home side and pulls small samples to average', () => {
    expect(impliedPoints(48, 6, true)).toBe(27)
    expect(impliedPoints(48, 6, false)).toBe(21)
    expect(opponentFactor([20], 10)).toBeLessThan(1.05)
    expect(opponentFactor([], 0)).toBe(1)
  })
})

describe('values', () => {
  it('sets replacement after every team fills its lineup', () => {
    const settings = parseSettings(rawLeague({ total_rosters: 2, roster_positions: ['QB', 'SUPER_FLEX', 'BN'] }))
    const oneQb = parseSettings(rawLeague({ total_rosters: 2, roster_positions: ['QB', 'BN'] }))
    const qbs = [24, 22, 20, 18, 10, 9, 8].map((points) => ({ positions: ['QB'], points }))
    expect(replacementLevels(settings, qbs).QB).toBe(9)
    expect(replacementLevels(oneQb, qbs).QB).toBe(16)
  })
  it('counts only future fantasy weeks, with playoffs weighted up', () => {
    const p = (week: number, points: number) => ({ week, points, status: 'playing' as const, outside: null, own: null, teammates: 0, spread: null, opponent: null, home: false, kickoff: null })
    expect(restOfSeasonValue([p(14, 15), p(15, 15), p(16, 5)], 10, [15, 16])).toBe(12.5)
  })
  it('ages running backs faster than receivers and rewards youth', () => {
    const years = (key: 'RB' | 'WR', age: number) => longTermValue(futureYears({ perGameOverReplacement: 6, gamesPlayed: 16, age, seasons: 5, draftPick: 20 }, key), undefined)
    expect(years('RB', 25)).toBeGreaterThan(years('RB', 29) * 1.4)
    expect(years('WR', 29) / years('WR', 25)).toBeGreaterThan(years('RB', 29) / years('RB', 25))
  })
  it('gives a high pick value before he produces, and patience to rebuilders', () => {
    const rookie = (draftPick: number | null) => futureYears({ perGameOverReplacement: -5, gamesPlayed: 10, age: 22, seasons: 1, draftPick }, 'WR')
    expect(rookie(5)[1]!).toBeGreaterThan(rookie(null)[1]! + 5)
    expect(longTermValue([10, 10, 10, 10], 'rebuilding')).toBeGreaterThan(longTermValue([10, 10, 10, 10], 'win-now'))
  })
  it('blends two seasons by games played', () => {
    expect(blendSeasons({ games: 10, perGame: 10 }, { games: 10, perGame: 20 }, 0.5)).toBeCloseTo(13.33)
    expect(blendSeasons(null, { games: 3, perGame: 8 })).toBe(8)
    expect(blendSeasons(null, null)).toBeNull()
  })
})

describe('market values', () => {
  it('names picks the same way for both sources', () => {
    expect([pickKey('2027 1st (Early)'), pickKey('2028 2nd'), pickKey('2027 Pick 1.01')]).toEqual(['2027-1-early', '2028-2', null])
    expect(parseDynastyDealer({ players: [{ sleeper_id: 'pick_2027_1_mid', position: 'PICK', base_value: 6 }, { sleeper_id: 'pick_2027_1_slot_01', position: 'PICK', base_value: 9 }, { sleeper_id: '4984', position: 'QB', base_value: 8 }] }).values).toEqual({ '2027-1-mid': 6, 4984: 8 })
    expect(parseFantasyCalc([{ player: { name: 'X', position: 'WR', sleeperId: null }, value: 1, trend30Day: 0 }]).values).toEqual({})
  })
  it('mixes formats for in-between scoring, with shares adding to one', () => {
    const { parts, adjusted } = fantasyCalcParts(parseSettings(rawLeague({ total_rosters: 11, scoring_settings: { rec: 0.7, bonus_rec_te: 0.3 } })), true)
    expect(parts).toHaveLength(4)
    expect(parts.reduce((a, p) => a + p.share, 0)).toBeCloseTo(1)
    expect(adjusted).toContain('10-team')
    expect(fantasyCalcParts(parseSettings(rawLeague({ total_rosters: 12, scoring_settings: { rec: 1 } })), false)).toMatchObject({ adjusted: null, parts: [{ share: 1 }] })
    expect(mix([{ share: 0.4, values: { values: { a: 100 }, trend: {} } }, { share: 0.6, values: { values: { a: 200 }, trend: {} } }]).values.a).toBe(160)
  })
  it('rescales the second source by rank before averaging', () => {
    const m = combineMarkets({ values: { a: 1000, b: 500, c: 100 }, trend: {} }, { a: 5, b: 9 })
    expect(m.values).toEqual({ a: 750, b: 750, c: 100 })
  })
})

// One league, used two ways: 2 teams, QB/RB/WR/FLEX/SUPER_FLEX.
const GAME = Date.parse(KICK)
function setup(change: { players?: Partial<Record<string, Partial<Player>>>; starters?: (string | null)[]; ir?: string[]; positions?: string[]; format?: 'redraft' | 'dynasty' } = {}) {
  const info: [string, string, number][] = [['q1', 'QB', 20], ['q2', 'QB', 16], ['r1', 'RB', 15], ['r2', 'RB', 9], ['w1', 'WR', 14], ['w2', 'WR', 8], ['w3', 'WR', 13], ['o1', 'QB', 18]]
  const players = new Map(info.map(([id, pos]) => [id, player(id, { positions: [pos], ...change.players?.[id] })]))
  const ours = info.map(([id]) => id).filter((id) => id !== 'o1')
  const raw = rawLeague({ total_rosters: 2, scoring_settings: { rec_yd: 0.1 }, ...(change.positions && { roster_positions: change.positions }) })
  const league: League = {
    id: 'L', name: 'T', season: 2026, status: 'in_season', previousId: null, settings: parseSettings(raw),
    teams: [parseTeam(rawRoster(1, { players: ours, reserve: change.ir ?? null }), new Map()), parseTeam(rawRoster(2, { players: ['o1'] }), new Map())],
    myRosterId: 1, tradedPicks: [], lastDraftedSeason: 2026, draftRounds: 2, week: 5, phase: 'regular', tradesAllowed: true,
    matchup: { week: 5, mine: { rosterId: 1, points: 0, starterPoints: [], starters: change.starters ?? ['q1', 'r1', 'w1', 'w3', 'q2'] }, opponent: { rosterId: 2, points: 0, starters: ['o1'], starterPoints: [] } },
  }
  const outside = new Map([5, 6].map((w) => [w, Object.fromEntries(info.map(([id, , pts]) => [id, { rec_yd: pts * 10 }]))]))
  const input: NumbersInput = { league, format: change.format ?? 'redraft', stance: undefined, players, season: season(), outside, market: null }
  return { league, numbers: leagueNumbers(input), team: league.teams[0]! }
}
const plan = (s: ReturnType<typeof setup>, now = GAME - 1) => planLineup(s.league, s.numbers, s.team, now)!

describe('lineup advice', () => {
  it('says nothing needs to change when that is true', () => {
    expect(plan(setup())).toMatchObject({ recommendation: null, start: [], sit: [] })
  })
  it('fills in for a player who is out, with every part of a recommendation', () => {
    const p = plan(setup({ players: { w1: { injury: 'Out' } } }))
    expect(p.start.map((n) => n.player.id)).toEqual(['r2'])
    expect(p.sit.map((n) => n.player.id)).toEqual(['w1'])
    const rec = p.recommendation!
    expect(rec).toMatchObject({ confidence: 'High', helps: 'Win now' })
    expect(rec.why.some((c) => c.kind === 'Fact' && c.text.includes('Out'))).toBe(true)
    for (const text of [rec.move, rec.upside, rec.downside, rec.confidenceNote]) expect(text.length).toBeGreaterThan(10)
  })
  it('replaces a player on bye', () => {
    expect(plan(setup({ players: { r1: { team: 'DEN' } } })).sit.map((n) => n.player.id)).toEqual(['r1'])
  })
  it('ignores swaps worth less than a point', () => {
    const p = plan(setup({ starters: ['q1', 'r1', 'w1', 'r2', 'q2'], players: { w3: { injury: 'Out' }, w2: {} } }))
    expect(p.recommendation).toBeNull()
  })
  it('never moves locked players or suggests someone whose game started', () => {
    const p = plan(setup({ starters: ['q1', 'r1', 'w2', 'r2', 'q2'] }), GAME + 1)
    expect(p.slots.every((s) => s.locked)).toBe(true)
    expect(p.recommendation).toBeNull()
  })
  it('points out a healthy player in an IR slot without starting him', () => {
    const p = plan(setup({ ir: ['w3'], starters: ['q1', 'r1', 'w1', 'r2', 'q2'] }))
    expect(p.slots.map((s) => s.id)).not.toContain('w3')
    expect(p.activate).toMatchObject([{ player: { player: { id: 'w3' } } }])
    expect(p.activate[0]!.gain).toBeCloseTo(4)
    const full = plan(setup({ ir: ['w3'], starters: ['q1', 'r1', 'w1', 'r2', 'q2'], players: { w2: { injury: 'IR' } } }))
    expect(full.stashable.map((n) => n.player.id)).toEqual(['w2'])
  })
  it('gives the stronger side the better win chance', () => {
    const s = setup()
    expect(forecastMatchup(s.league, s.numbers, ['q1', 'r1', 'w1', 'w3', 'q2'], GAME - 1)!.winChance).toBeGreaterThan(0.9)
  })
})

describe('format changes value', () => {
  it('makes a backup quarterback worth more in superflex than in a one-quarterback league', () => {
    const sf = setup().numbers.players.get('q2')!
    const one = setup({ positions: ['QB', 'RB', 'WR', 'FLEX', 'BN'] }).numbers.players.get('q2')!
    expect(sf.now).toBeGreaterThan(one.now)
  })
  it('gives redraft no long-term value, and dynasty values that favor youth', () => {
    expect(setup().numbers.players.get('r1')!.longTerm).toBeNull()
    const age = (birthDate: string) => setup({ format: 'dynasty', players: { r1: { birthDate, draftPick: 10 } } }).numbers.players.get('r1')!
    const young = age('2003-01-01'), old = age('1995-01-01')
    expect(young.longTerm!).toBeGreaterThan(old.longTerm!)
    expect(young.now).toBe(old.now)
  })
})

describe('reading the numbers', () => {
  const n = (id: string, position: string, market: number | null, appIndex: number | null = market) => ({ player: player(id, { positions: [position] }), market, appIndex }) as PlayerNumbers
  it('ranks players within their position and leaves unlisted players out', () => {
    const r = valueRanks([n('a', 'WR', 900), n('b', 'RB', 1000), n('c', 'WR', 950), n('d', 'WR', null)])
    expect(Object.fromEntries(r.position)).toEqual({ a: 2, b: 1, c: 1 })
    expect(r.top).toBe(1000)
  })
  it('puts the gap between app and market into words', () => {
    expect([n('a', 'WR', 1000, 1300), n('a', 'WR', 1000, 700), n('a', 'WR', 1000, 1100), n('a', 'WR', 1000, null), n('a', 'WR', null)].map(priceOpinion)).toEqual(['more', 'less', 'same', 'backup', null])
  })
  it('explains every term in the guide', () => {
    expect(GUIDE.flatMap((g) => g.terms).sort()).toEqual(Object.keys(GLOSSARY).sort())
  })
})
