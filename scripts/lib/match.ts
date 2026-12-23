/** Joins Sleeper players to nflverse IDs. Uses ID mappings only, never names. */

export interface SleeperRow {
  player_id: string
  gsis_id?: string | null
  sportradar_id?: string | null
  espn_id?: number | string | null
  rotowire_id?: number | string | null
  yahoo_id?: number | string | null
}
export type Row = Record<string, string>

/** Shared IDs, most trusted first. sleeper_id is the direct mapping; the rest are other providers' IDs. */
const KEYS = ['sleeper_id', 'sportradar_id', 'rotowire_id', 'espn_id', 'yahoo_id'] as const
type Key = (typeof KEYS)[number]
export type Lookups = Record<Key, Map<string, string>>

const clean = (v: unknown): string | null => {
  const s = v === null || v === undefined ? '' : String(v).trim()
  return s === '' || s === 'NA' ? null : s
}
const GSIS = /^\d{2}-\d{7}$/

/** Earlier tables win when two disagree. An ID claimed by two players in one table is dropped as unsafe. */
export function buildLookups(tables: Row[][]): Lookups {
  const build = (column: Key) => {
    const out = new Map<string, string>()
    for (const rows of tables) {
      const seen = new Map<string, string | null>()
      for (const row of rows) {
        const key = clean(row[column])
        const gsis = clean(row.gsis_id)
        if (!key || !gsis || !GSIS.test(gsis)) continue
        const before = seen.get(key)
        seen.set(key, before === undefined || before === gsis ? gsis : null)
      }
      for (const [key, gsis] of seen) if (gsis && !out.has(key)) out.set(key, gsis)
    }
    return out
  }
  return Object.fromEntries(KEYS.map((key) => [key, build(key)])) as Lookups
}

export interface MatchResult { gsisId: string | null; conflict: boolean }

export function matchPlayer(p: SleeperRow, l: Lookups): MatchResult {
  const own = clean(p.gsis_id)
  const lookup = (key: Key) => {
    const value = clean(key === 'sleeper_id' ? p.player_id : p[key])
    return value ? l[key].get(value) : undefined
  }
  const [direct, ...others] = KEYS.map(lookup)
  const candidates = [direct, own && GSIS.test(own) ? own : undefined, ...others].filter((x): x is string => x !== undefined)
  return { gsisId: candidates[0] ?? null, conflict: new Set(candidates).size > 1 }
}
