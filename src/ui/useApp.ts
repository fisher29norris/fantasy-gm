import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PlayerIndex } from '../core/players.ts'
import type { Format, League, LeagueSummary } from '../core/types.ts'
import { EMPTY, loadSaved, type Loaded } from '../data/load.ts'
import { fetchNfl, type NflData } from '../data/nfl.ts'
import { NO_PREFS, readPrefs, writePrefs, type LeaguePrefs, type Prefs } from '../data/prefs.ts'
import { createStore } from '../data/store.ts'
import { createSleeper } from '../platforms/sleeper/index.ts'

const platform = createSleeper()
const store = createStore()
const REFRESH_AFTER = 5 * 60_000

export function useApp() {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs)
  const [nfl, setNfl] = useState<Loaded<NflData>>(EMPTY)
  const [summaries, setSummaries] = useState<Loaded<LeagueSummary[]>>(EMPTY)
  const [leagues, setLeagues] = useState<Record<string, Loaded<League>>>({})
  const [trending, setTrending] = useState<Loaded<Map<string, number>>>(EMPTY)
  const [refreshing, setRefreshing] = useState(false)
  const lastRun = useRef(0)
  const generation = useRef(0)

  const save = useCallback((change: (p: Prefs) => Prefs) => {
    setPrefs((p) => {
      const next = change(p)
      writePrefs(next)
      return next
    })
  }, [])

  const userId = prefs.user?.id ?? null

  const refresh = useCallback(async () => {
    if (!userId) return
    const run = ++generation.current
    lastRun.current = Date.now()
    setRefreshing(true)
    // A slow response from an earlier refresh must not overwrite a newer one.
    const live = <T,>(set: (s: Loaded<T>) => void) => (s: Loaded<T>) => { if (run === generation.current) set(s) }
    const loadLeague = (id: string) =>
      loadSaved<League>(store, `league:${id}`, () => platform.league(id, userId), live((s) => setLeagues((all) => ({ ...all, [id]: s }))))
    const started = new Set<string>()
    const loadLeagues = async () => {
      const jobs: Promise<void>[] = []
      await loadSaved<LeagueSummary[]>(store, `leagues:${userId}`, () => platform.leagues(userId), live((s) => {
        setSummaries(s)
        for (const l of s.data ?? []) if (!started.has(l.id)) { started.add(l.id); jobs.push(loadLeague(l.id)) }
      }))
      await Promise.all(jobs)
    }
    await Promise.all([
      loadSaved(store, 'nfl', fetchNfl, live(setNfl)),
      loadSaved(store, 'trending', () => platform.trendingAdds(), live(setTrending)),
      loadLeagues(),
    ])
    if (run === generation.current) setRefreshing(false)
  }, [userId])

  useEffect(() => {
    void refresh()
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRun.current > REFRESH_AFTER) void refresh()
    }
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('online', refresh)
    return () => {
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('online', refresh)
    }
  }, [refresh])

  const players: PlayerIndex = useMemo(() => new Map((nfl.data?.players.players ?? []).map((p) => [p.id, p])), [nfl.data])

  const list = summaries.data ?? []
  const leagueId = list.some((l) => l.id === prefs.leagueId) ? prefs.leagueId : (list[0]?.id ?? null)
  const league = leagueId ? (leagues[leagueId] ?? EMPTY) : EMPTY
  const formatOf = (l: League): Format | null => prefs.leagues[l.id]?.format ?? l.settings.detectedFormat

  return {
    prefs, nfl, players, summaries, leagues, leagueId, league, trending, refreshing, refresh, formatOf,
    signIn: async (username: string) => {
      const user = await platform.findUser(username)
      if (user) save(() => ({ ...NO_PREFS, user }))
      return user !== null
    },
    signOut: async () => {
      generation.current++
      await store.remove('league')
      setLeagues({})
      setSummaries(EMPTY)
      save(() => NO_PREFS)
    },
    selectLeague: (id: string) => save((p) => ({ ...p, leagueId: id })),
    setLeaguePrefs: (id: string, change: LeaguePrefs) =>
      save((p) => ({ ...p, leagues: { ...p.leagues, [id]: { ...p.leagues[id], ...change } } })),
  }
}

export type AppState = ReturnType<typeof useApp>
