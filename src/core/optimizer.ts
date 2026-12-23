/** Best legal lineup from projected points. Exact, not greedy: it solves the slot assignment problem. */

export interface Candidate {
  id: string
  positions: string[]
  points: number
  /** Kickoff in ms. Later games go in flexible slots when it costs nothing. */
  kickoff?: number | null
}
export interface SlotRule { eligible: string[] | null }

export interface Lineup { slots: (string | null)[]; points: number }

const fits = (c: Candidate, s: SlotRule) => s.eligible !== null && c.positions.some((p) => s.eligible!.includes(p))

/**
 * `fixed` holds slots whose game has started: they can't change, and their players can't move.
 * A slot is left empty only when no candidate can fill it.
 */
export function optimize(slots: SlotRule[], candidates: Candidate[], fixed: ReadonlyMap<number, string | null> = new Map()): Lineup {
  const taken = new Set([...fixed.values()].filter((x) => x !== null))
  const pool = candidates.filter((c) => !taken.has(c.id))
  const open = slots.map((_, i) => i).filter((i) => !fixed.has(i))
  const result: (string | null)[] = slots.map((_, i) => fixed.get(i) ?? null)

  const kickoffs = [...new Set(pool.map((c) => c.kickoff ?? 0))].sort((a, b) => a - b)
  // Any legal player beats an empty slot, even one projected below zero.
  const FILL = 1000
  const weight = (slot: number, c: Candidate) => {
    const rule = slots[slot]!
    if (!fits(c, rule)) return 0
    const late = kickoffs.indexOf(c.kickoff ?? 0) / Math.max(1, kickoffs.length)
    return FILL + c.points + late * rule.eligible!.length * 1e-4
  }
  assign(open.length, pool.length, (r, c) => weight(open[r]!, pool[c]!)).forEach((c, r) => {
    const candidate = c === null ? undefined : pool[c]
    if (candidate && fits(candidate, slots[open[r]!]!)) result[open[r]!] = candidate.id
  })
  const points = new Map(candidates.map((c) => [c.id, c.points]))
  return { slots: result, points: result.reduce((a, id) => a + (id ? (points.get(id) ?? 0) : 0), 0) }
}

/** Hungarian algorithm for the highest total weight. Returns the column for each row. */
function assign(rows: number, columns: number, weight: (r: number, c: number) => number): (number | null)[] {
  if (rows === 0) return []
  const n = rows, m = Math.max(rows, columns)
  const cost = (r: number, c: number) => (c < columns ? -weight(r, c) : 0)
  const u = new Float64Array(n + 1), v = new Float64Array(m + 1)
  const match = new Int32Array(m + 1), way = new Int32Array(m + 1)
  for (let i = 1; i <= n; i++) {
    match[0] = i
    let j0 = 0
    const min = new Float64Array(m + 1).fill(Infinity)
    const used = new Uint8Array(m + 1)
    do {
      used[j0] = 1
      const i0 = match[j0]!
      let delta = Infinity, j1 = 0
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue
        const cur = cost(i0 - 1, j - 1) - u[i0]! - v[j]!
        if (cur < min[j]!) { min[j] = cur; way[j] = j0 }
        if (min[j]! < delta) { delta = min[j]!; j1 = j }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[match[j]!]! += delta; v[j]! -= delta } else min[j]! -= delta
      }
      j0 = j1
    } while (match[j0] !== 0)
    do {
      const j1 = way[j0]!
      match[j0] = match[j1]!
      j0 = j1
    } while (j0)
  }
  const out = new Array<number | null>(n).fill(null)
  for (let j = 1; j <= columns; j++) if (match[j]) out[match[j]! - 1] = j - 1
  return out
}
