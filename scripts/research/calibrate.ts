/**
 * Learns the dynasty curves from past seasons and reports how well they predict seasons they never saw.
 * Usage: node scripts/research/calibrate.ts <folder with stats_player_week_YYYY.csv and players.csv> [--write]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { YEARS, blendSeasons, features, type CurveKey, type DynastyInput } from '../../src/core/value/dynasty.ts'
import { parseCsv, parseStats } from '../lib/nflverse.ts'

const FIRST = 2012, LAST = 2025, SPLIT = 2020
const [folder, flag] = process.argv.slice(2)
const LAST_SHARE = flag?.startsWith('--last=') ? Number(flag.slice(7)) : undefined
if (!folder) throw new Error('Pass the data folder.')
/** Per-game rank treated as replacement: roughly the starters in a 12-team league with two flex spots. */
const REPLACEMENT: Record<CurveKey, number> = { QB: 13, QB_SF: 26, RB: 36, WR: 48, TE: 14 }

interface Season { id: string; season: number; games: number; perGame: number }
const people = new Map(parseCsv(readFileSync(join(folder, 'players.csv'), 'utf8')).map((r) => [r.gsis_id!, r]))
const bySeason = new Map<string, Season>()
const positions = new Map<string, string>()
for (let y = FIRST; y <= LAST; y++) {
  for (const [id, games] of Map.groupBy(parseStats(readFileSync(join(folder, `stats_player_week_${y}.csv`), 'utf8')), (g) => g.id)) {
    const s = (k: string) => games.reduce((a, g) => a + (g.stats[k] ?? 0), 0)
    const points = s('pass_yd') * 0.04 + s('pass_td') * 4 - s('pass_int') + (s('rush_yd') + s('rec_yd')) * 0.1 + (s('rush_td') + s('rec_td')) * 6 + s('rec') - 2 * s('fum_lost')
    bySeason.set(`${id}-${y}`, { id, season: y, games: games.length, perGame: points / games.length })
    positions.set(id, games[0]!.position)
  }
}

interface Example { x: DynastyInput; season: number; now: number; next: (number | null)[] }
function examples(key: CurveKey): Example[] {
  const position = key.slice(0, 2)
  const all = [...bySeason.values()].filter((s) => positions.get(s.id) === position)
  const level = new Map<number, number>()
  for (let y = FIRST; y <= LAST; y++) {
    const ranked = all.filter((s) => s.season === y && s.games >= 6).map((s) => s.perGame).sort((a, b) => b - a)
    level.set(y, ranked[REPLACEMENT[key] - 1]!)
  }
  const production = (s: Season) => {
    const last = bySeason.get(`${s.id}-${s.season - 1}`)
    return blendSeasons(s, last ?? null, LAST_SHARE)!
  }
  const above = (s: Season | undefined) => (s ? Math.max(0, s.perGame - level.get(s.season)!) * s.games : 0)
  return all.flatMap((s) => {
    const p = people.get(s.id)
    if (!p?.birth_date || !p.rookie_season) return []
    return [{
      season: s.season, now: above(s),
      x: {
        perGameOverReplacement: production(s) - level.get(s.season)!, gamesPlayed: s.games,
        age: s.season + 1 - new Date(p.birth_date).getTime() / 31_557_600_000 - 1970,
        seasons: s.season - Number(p.rookie_season) + 1, draftPick: Number(p.draft_pick) || null,
      },
      next: Array.from({ length: YEARS }, (_, i) => (s.season + i + 1 > LAST ? null : above(bySeason.get(`${s.id}-${s.season + i + 1}`)))),
    }]
  })
}

/** Ridge regression by Gaussian elimination. */
function fit(rows: number[][], y: number[], ridge = 5): number[] {
  const n = rows[0]!.length
  const m = Array.from({ length: n }, (_, i) => [
    ...Array.from({ length: n }, (_, j) => rows.reduce((a, r) => a + r[i]! * r[j]!, 0) + (i === j && i > 0 ? ridge : 0)),
    rows.reduce((a, r, k) => a + r[i]! * y[k]!, 0),
  ])
  for (let i = 0; i < n; i++) {
    const pivot = m.slice(i).reduce((b, r, k) => (Math.abs(r[i]!) > Math.abs(m[b]![i]!) ? k + i : b), i)
    ;[m[i], m[pivot]] = [m[pivot]!, m[i]!]
    for (let r = 0; r < n; r++) {
      if (r === i || m[i]![i] === 0) continue
      const f = m[r]![i]! / m[i]![i]!
      for (let c = i; c <= n; c++) m[r]![c]! -= f * m[i]![c]!
    }
  }
  return m.map((r, i) => (r[i] ? r[n]! / r[i]! : 0))
}

function spearman(a: number[], b: number[]) {
  const rank = (v: number[]) => {
    const order = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0])
    const out = new Array<number>(v.length)
    for (let i = 0; i < order.length;) {
      let j = i
      while (j < order.length && order[j]![0] === order[i]![0]) j++
      for (let k = i; k < j; k++) out[order[k]![1]] = (i + j - 1) / 2
      i = j
    }
    return out
  }
  const [x, y] = [rank(a), rank(b)]
  const mean = (a.length - 1) / 2
  const dot = (p: number[], q: number[]) => p.reduce((s, v, i) => s + (v - mean) * (q[i]! - mean), 0)
  return dot(x, y) / Math.sqrt(dot(x, x) * dot(y, y))
}

const weights = {} as Record<CurveKey, number[][]>
for (const key of ['QB', 'QB_SF', 'RB', 'WR', 'TE'] as CurveKey[]) {
  const data = examples(key)
  const train = (rows: Example[], last: number) => Array.from({ length: YEARS }, (_, k) => {
    const usable = rows.filter((e) => e.next[k] !== null && e.season + k + 1 <= last)
    return fit(usable.map((e) => features(e.x, key)), usable.map((e) => e.next[k]!))
  })
  const early = train(data, SPLIT)
  // Judge on relevant players: anyone near replacement level or recently drafted high.
  const test = data.filter((e) => e.season >= SPLIT && e.season <= LAST - 3 && (e.now > 0 || (e.x.seasons <= 2 && (e.x.draftPick ?? 999) <= 64)))
  const actual = test.map((e) => e.next[0]! + e.next[1]! + e.next[2]!)
  const predicted = test.map((e) => early.slice(0, 3).reduce((a, w) => a + Math.max(0, w.reduce((s, c, i) => s + c * features(e.x, key)[i]!, 0)), 0))
  console.log(key, 'players', test.length, '| rank agreement with next 3 seasons: model', spearman(predicted, actual).toFixed(2), 'vs this season alone', spearman(test.map((e) => e.now), actual).toFixed(2))
  weights[key] = train(data, LAST).map((w) => w.map((v) => Math.round(v * 1000) / 1000))
}
if (flag === '--write') writeFileSync('src/core/value/curves.json', JSON.stringify({ trainedOn: `${FIRST}-${LAST}`, weights }, null, 1) + '\n')
