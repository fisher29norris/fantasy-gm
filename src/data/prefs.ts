import type { Format, Stance } from '../core/types.ts'

export interface LeaguePrefs { format?: Format; stance?: Stance }
export interface Prefs {
  user: { id: string; name: string } | null
  leagueId: string | null
  leagues: Record<string, LeaguePrefs>
}

const KEY = 'fantasy-gm-v1:prefs'
export const NO_PREFS: Prefs = { user: null, leagueId: null, leagues: {} }

export function readPrefs(): Prefs {
  try {
    return { ...NO_PREFS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) }
  } catch {
    return NO_PREFS
  }
}

export function writePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Private browsing can refuse storage. The app still works for this visit.
  }
}
