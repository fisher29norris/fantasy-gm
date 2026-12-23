import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { buildLookups, matchPlayer } from '../scripts/lib/match.ts'
import { parseGames, parseStats } from '../scripts/lib/nflverse.ts'
import { loadSaved, type Loaded } from '../src/data/load.ts'
import { createStore } from '../src/data/store.ts'

describe('player matching', () => {
  const A = '00-0000001', B = '00-0000002'
  const lookups = buildLookups([
    [{ sleeper_id: '10', gsis_id: A, rotowire_id: '7' }],
    [{ sleeper_id: '10', gsis_id: B }, { sleeper_id: 'NA', gsis_id: B, espn_id: '55' }, { espn_id: '66', gsis_id: A }, { espn_id: '66', gsis_id: B }],
  ])
  it('prefers the direct mapping, then other shared IDs', () => {
    expect(matchPlayer({ player_id: '10' }, lookups)).toEqual({ gsisId: A, conflict: false })
    expect(matchPlayer({ player_id: '11', rotowire_id: 7 }, lookups).gsisId).toBe(A)
    expect(matchPlayer({ player_id: '12', gsis_id: ` ${B}` }, lookups).gsisId).toBe(B)
  })
  it('flags disagreement and refuses ambiguous or malformed IDs', () => {
    expect(matchPlayer({ player_id: '10', espn_id: 55 }, lookups)).toEqual({ gsisId: A, conflict: true })
    expect(matchPlayer({ player_id: '13', espn_id: 66, gsis_id: 'junk' }, lookups)).toEqual({ gsisId: null, conflict: false })
    expect(matchPlayer({ player_id: 'NA' }, lookups).gsisId).toBeNull()
  })
})

describe('saved data', () => {
  const run = async (key: string, fetcher: () => Promise<string>, store = createStore('test')) => {
    const states: Loaded<string>[] = []
    await loadSaved(store, key, fetcher, (s) => states.push(s))
    return states
  }
  it('shows the saved copy first and keeps it when a refresh fails', async () => {
    await run('a', async () => 'old')
    const ok = await run('a', async () => 'new')
    expect(ok.map((s) => s.data)).toEqual(['old', 'new'])
    const failed = await run('a', async () => { throw new Error('Sleeper returned 500') })
    expect(failed.at(-1)).toMatchObject({ data: 'new', error: 'Sleeper returned 500', loading: false })
    expect(failed.at(-1)!.savedAt).toBeTypeOf('number')
  })
  it('still shows fresh data when the device refuses storage', async () => {
    const broken = { get: async () => { throw new Error('blocked') }, set: async () => { throw new Error('full') }, remove: async () => {} }
    expect((await run('b', async () => 'fresh', broken)).at(-1)).toMatchObject({ data: 'fresh', error: null })
  })
  it('removes only the keys asked for', async () => {
    const store = createStore('test-remove')
    await store.set('league:1', 1); await store.set('nfl', 2)
    await store.remove('league')
    expect(await store.get('league:1')).toBeNull()
    expect((await store.get<number>('nfl'))?.value).toBe(2)
  })
})

describe('reading nflverse stats', () => {
  const header = 'player_id,player_display_name,position,season,week,season_type,team,opponent_team,attempts,carries,targets,passing_yards,passing_tds,passing_interceptions,passing_2pt_conversions,rushing_yards,rushing_tds,rushing_2pt_conversions,receptions,receiving_yards,receiving_tds,receiving_2pt_conversions,fumbles_total,fumbles_lost_total,special_teams_tds'
  const row = 'X,Two Way,CB,2026,3,REG,LA,KC,0,0,7,0,0,0,0,0,0,0,5,60,1,0,0,0,0'
  it('uses the fantasy position for a player listed on defense', () => {
    expect(parseStats(`${header}\n${row}`)).toHaveLength(0)
    expect(parseStats(`${header}\n${row}`, new Map([['X', 'WR']]))[0]).toMatchObject({ position: 'WR', team: 'LAR', targets: 7, stats: { rec: 5, rec_yd: 60, rec_td: 1 } })
  })
  it('stops when a column it needs disappears', () => {
    expect(() => parseStats(`${header.replace('receptions', 'catches')}\n${row}`)).toThrow('receptions')
  })
  it('reads kickoff times as US Eastern, in both halves of the year', () => {
    const csv = 'season,game_type,week,gameday,gametime,away_team,home_team,spread_line,total_line\n2026,REG,1,2026-09-13,13:00,KC,LA,3,45\n2026,REG,16,2026-12-24,20:15,HOU,PHI,,'
    const [a, b] = parseGames(csv, [2026])
    expect([a!.kickoff, a!.home, b!.kickoff, b!.spread]).toEqual(['2026-09-13T17:00:00.000Z', 'LAR', '2026-12-25T01:15:00.000Z', null])
  })
})
