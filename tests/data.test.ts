import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { buildLookups, matchPlayer } from '../scripts/lib/match.ts'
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
