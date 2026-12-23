import { describe, expect, it } from 'vitest'
import { buildModel, buildWork, type PlayerGame } from '../scripts/lib/nflverse.ts'
import type { Skill } from '../src/core/estimate.ts'
import { Projector, type SeasonData } from '../src/core/project.ts'
import { STAT_KEYS, type StatLine } from '../src/core/scoring.ts'
import { crewOf, packWork, shiftWork, unpackWork, type Work } from '../src/core/teammates.ts'
import type { Player } from '../src/core/types.ts'
import { player } from './fixtures.ts'

const work = (carries: number, targets: number, then: Work['then']): Work => ({ carries, targets, baseCarries: carries, baseTargets: targets, then })
const LINE: StatLine = { rush_yd: 20, rush_td: 0.2, rec: 1, rec_yd: 8, rec_td: 0.1, pass_yd: 0 }
const backup = work(5, 2, { carries: 18, same: 4, cross: 0 })
const starter = work(18, 4, { carries: 5, same: 2, cross: 0 })
const back = (w: Work) => ({ position: 'RB' as Skill, work: w })

describe('teammate absences', () => {
  it('gives a backup more work when the starter is newly out', () => {
    const got = shiftWork(LINE, 'RB', backup, crewOf([back(backup)]))
    // 60% of 18 freed carries, all his because no other back is left.
    expect(got.rush_yd).toBeCloseTo(20 * (5 + 0.6 * 18) / 5)
    expect(got.rec).toBeGreaterThan(1)
    expect(got.pass_yd).toBe(0)
  })
  it('changes nothing when the same teammates are available as before', () => {
    expect(shiftWork(LINE, 'RB', backup, crewOf([back(backup), back(starter)]))).toEqual(LINE)
  })
  it('takes work away when the starter returns, never below zero', () => {
    const filledIn = work(16, 3, { carries: 0, same: 0, cross: 0 })
    const got = shiftWork(LINE, 'RB', filledIn, crewOf([back(filledIn), back(starter)]))
    expect(got.rush_yd).toBeLessThan(20)
    const tiny = work(0.1, 0.1, { carries: 0, same: 0, cross: 0 })
    expect(shiftWork(LINE, 'RB', tiny, crewOf([back(tiny), back(starter)])).rush_yd).toBe(0)
  })
  it('skips quarterbacks and players with no games for this team', () => {
    expect(shiftWork(LINE, 'QB', backup, crewOf([]))).toBe(LINE)
    expect(shiftWork(LINE, 'RB', work(5, 2, null), crewOf([]))).toBe(LINE)
  })
  it('survives the trip through the data file', () => {
    expect(unpackWork(packWork(backup))).toEqual(backup)
    expect(unpackWork(packWork(work(5, 2, null))).then).toBeNull()
  })
})

const game = (id: string, week: number, carries: number, change: Partial<PlayerGame> = {}): PlayerGame =>
  ({ id, name: id, position: 'RB', season: 2026, week, team: 'KC', opponent: 'DEN', attempts: 0, carries, targets: 0, stats: {}, ...change })

describe('past workloads', () => {
  const model = buildModel([game('star', 1, 20), game('star', 2, 20), game('sub', 1, 4), game('sub', 2, 4), game('sub', 3, 12)], [], 2026, 4)
  it('counts a teammate only for the games he played', () => {
    const w = buildWork(model, 2026, new Map([['star', 'KC'], ['sub', 'KC']]))
    expect(w.get('star')!.then!.carries).toBeCloseTo(w.get('sub')!.carries)
    // The starter missed the newest of three games, so he counts for less than two thirds.
    expect(w.get('sub')!.then!.carries).toBeGreaterThan(0)
    expect(w.get('sub')!.then!.carries).toBeLessThan(20 * 2 / 3)
  })
  it('leaves out players whose availability is unknown, and games for another team', () => {
    expect(buildWork(model, 2026, new Map([['sub', 'KC']])).get('sub')!.then!.carries).toBe(0)
    expect(buildWork(model, 2026, new Map([['star', 'KC'], ['sub', 'DEN']])).get('sub')!.then).toBeNull()
  })
})

describe('projector with teammates', () => {
  const stat = (line: StatLine) => STAT_KEYS.map((k) => line[k] ?? 0)
  const data: SeasonData = {
    season: 2026, week: 5, results: {}, last: {}, matchups: {},
    games: [5, 6].map((week) => ({ week, home: 'KC', away: 'BUF', kickoff: '2026-10-11T17:00:00.000Z' })),
    base: { sub: stat({ rush_yd: 20 }), star: stat({ rush_yd: 80 }) },
    work: { sub: packWork(backup), star: packWork(starter) },
  }
  const rules = [{ key: 'rush_yd', label: '', points: 0.1, understood: true }]
  const sub = player('sub', { positions: ['RB'], gsisId: 'sub' })
  const star = (change: Partial<Player>) => player('star', { positions: ['RB'], gsisId: 'star', ...change })
  const run = (all: Player[], week = 5, d = data) => new Projector(d, new Map(), rules, 5, all).project(sub, week)
  it('raises the backup only in weeks the starter misses', () => {
    expect(run([sub, star({})]).own).toBeCloseTo(2)
    const out = [sub, star({ injury: 'Out' })]
    expect(run(out).own).toBeGreaterThan(3)
    expect(run(out).teammates).toBeCloseTo(run(out).own! - 2)
    expect(run(out, 6).own).toBeCloseTo(2)
  })
  it('counts practice squad players as unavailable', () => {
    expect(run([sub, star({})], 5, { ...data, practice: ['star'] }).own).toBeGreaterThan(3)
  })
  it('makes no change without the player list or with older saved data', () => {
    expect(run([]).own).toBeCloseTo(2)
    expect(run([sub, star({ injury: 'Out' })], 5, { ...data, work: undefined }).own).toBeCloseTo(2)
  })
})
