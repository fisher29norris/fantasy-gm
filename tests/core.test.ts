import { describe, expect, it } from 'vitest'
import { lineupIssues } from '../src/core/lineup.ts'
import { futurePicks } from '../src/core/picks.ts'
import { freeAgents, unmatched } from '../src/core/players.ts'
import { standings } from '../src/core/standings.ts'
import type { League } from '../src/core/types.ts'
import { parseTeam } from '../src/platforms/sleeper/index.ts'
import { parseSettings } from '../src/platforms/sleeper/settings.ts'
import { player, rawLeague, rawRoster } from './fixtures.ts'

const league = (change: Partial<League> = {}): League => ({
  id: 'L1', name: 'Test', season: 2026, status: 'in_season', previousId: null, settings: parseSettings(rawLeague()),
  teams: [1, 2, 3].map((n) => parseTeam(rawRoster(n), new Map())), myRosterId: 1, tradedPicks: [], lastDraftedSeason: 2026,
  draftRounds: 2, matchup: null, tradesAllowed: true, week: 5, phase: 'regular', ...change,
})
const index = (...list: ReturnType<typeof player>[]) => new Map(list.map((p) => [p.id, p]))

describe('standings', () => {
  it('orders by record, counts ties as half, then uses points', () => {
    const t = (id: number, wins: number, losses: number, ties: number, fpts: number) => parseTeam(rawRoster(id, { settings: { wins, losses, ties, fpts } }), new Map())
    expect(standings([t(1, 5, 5, 0, 900), t(2, 5, 4, 1, 800), t(3, 5, 5, 0, 950)]).map((r) => r.team.rosterId)).toEqual([2, 3, 1])
  })
})

describe('future picks', () => {
  it('starts after the last finished draft and moves traded picks', () => {
    const l = league({ tradedPicks: [
      { season: 2026, round: 1, originalRosterId: 2, ownerRosterId: 1 },
      { season: 2027, round: 1, originalRosterId: 2, ownerRosterId: 1 },
      { season: 2028, round: 2, originalRosterId: 1, ownerRosterId: 3 },
    ] })
    const picks = futurePicks(l, true)!
    const mine = picks.get(1)!
    expect(new Set(mine.map((p) => p.season))).toEqual(new Set([2027, 2028, 2029]))
    expect(mine).toContainEqual({ season: 2027, round: 1, originalRosterId: 2 })
    expect(mine).not.toContainEqual({ season: 2028, round: 2, originalRosterId: 1 })
    expect([...picks.values()].flat()).toHaveLength(3 * 3 * 2)
  })
  it('includes this season until its draft is done', () => {
    expect(futurePicks(league({ lastDraftedSeason: 2025 }), true)!.get(1)![0]!.season).toBe(2026)
  })
  it('shows none for redraft, or when rounds are unknown', () => {
    expect(futurePicks(league(), false)).toBeNull()
    expect(futurePicks(league({ draftRounds: null }), true)).toBeNull()
  })
})

describe('free agents', () => {
  const teams = [parseTeam(rawRoster(1, { players: ['1'], taxi: ['2'] }), new Map()), parseTeam(rawRoster(2, { players: ['2'] }), new Map())]
  const pool = index(player('1'), player('2'), player('3', { name: "Ja'Marr Élan", searchRank: 9 }), player('4', { searchRank: 5 }), player('5', { positions: ['K'] }), player('6', { positions: ['QB'], searchRank: null }))
  it('leaves out rostered players and positions the league does not start', () => {
    expect(freeAgents(league({ teams }), pool).map((p) => p.id)).toEqual(['4', '3', '6'])
  })
  it('puts trending players first and searches past punctuation and accents', () => {
    expect(freeAgents(league({ teams }), pool, { trending: new Map([['6', 50]]) })[0]!.id).toBe('6')
    expect(freeAgents(league({ teams }), pool, { text: 'jamarr elan' }).map((p) => p.id)).toEqual(['3'])
    expect(freeAgents(league({ teams }), pool, { position: 'QB' }).map((p) => p.id)).toEqual(['6'])
  })
})

describe('players without a team', () => {
  it('appear only when searched for or being added', () => {
    const pool = index(player('1', { team: null, name: 'Old Star' }))
    expect(freeAgents(league(), pool)).toEqual([])
    expect(freeAgents(league(), pool, { text: 'old' })).toHaveLength(1)
    expect(freeAgents(league(), pool, { trending: new Map([['1', 3]]) })).toHaveLength(1)
  })
})

describe('unmatched report', () => {
  it('lists unknown and unlinked players once each, but not defenses', () => {
    const teams = [parseTeam(rawRoster(1, { players: ['1', '2', '404', 'KC'] }), new Map())]
    const players = index(player('1'), player('2', { gsisId: null }), player('KC', { positions: ['DEF'], gsisId: null }))
    const report = unmatched([league({ teams }), league({ teams })], players)
    expect(report.map((r) => [r.id, r.reason]).sort()).toEqual([['2', 'no-stats-id'], ['404', 'missing-from-file']])
  })
})

describe('lineup check', () => {
  it('flags empty slots and players who are out, but not questionable ones', () => {
    const l = league({ matchup: { week: 5, opponent: null, mine: { rosterId: 1, points: 0, starterPoints: [], starters: ['1', null, '2', '3'] } } })
    const players = index(player('1', { injury: 'Questionable' }), player('2', { injury: 'IR' }), player('3', { team: null }))
    expect(lineupIssues(l, players).map((x) => [x.slot, x.kind])).toEqual([['RB', 'empty'], ['WR', 'out'], ['Flex', 'no-team']])
  })
})
