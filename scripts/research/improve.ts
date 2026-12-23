/**
 * Tests three changes to the app's projection against actual points: injured teammates, better usage data
 * and a smarter blend with Sleeper. Settings are chosen on 2023 to 2025; pass --test to score 2026.
 * Usage: node scripts/research/improve.ts <data folder> [--test]   (run usage.ts first)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyMatchup, baseLine, isSkill, PARAMS, type Matchup, type Norms, type Skill } from '../../src/core/estimate.ts'
import { score, type StatLine } from '../../src/core/scoring.ts'
import type { Player, ScoringRule } from '../../src/core/types.ts'
import { buildModel, parseCsv, parseGames, parseStats, teamCode, type PlayerGame } from '../lib/nflverse.ts'

const folder = process.argv[2]
const test = process.argv.includes('--test')
if (!folder) throw new Error('Pass the data folder.')
const read = (f: string) => readFileSync(join(folder, f), 'utf8')
const YEARS = [2022, 2023, 2024, 2025, 2026]
const TRAIN = [2023, 2024, 2025]
type Volume = 'attempts' | 'carries' | 'targets'
const VOLUMES: Volume[] = ['attempts', 'carries', 'targets']

const PPR: ScoringRule[] = Object.entries({ pass_yd: 0.04, pass_td: 4, pass_int: -1, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 })
  .map(([key, points]) => ({ key, points, label: key, understood: true }))

// ---- Load ----
const stats = YEARS.flatMap((y) => parseStats(read(`stats_player_week_${y}.csv`)))
const games = parseGames(read('games.csv'), YEARS)
const usage = JSON.parse(read('usage.json')) as Record<string, { rushTd: number; recTd: number; rec: number; recYd: number; carries: number; targets: number }>
const lastWeek = Math.max(...stats.filter((g) => g.season === 2026).map((g) => g.week))
const gkey = (id: string, s: number, w: number) => `${id}-${s}-${w}`
const actualOf = new Map(stats.map((g) => [gkey(g.id, g.season, g.week), g]))

const gsisOfPfr = new Map<string, string>()
const gsisOfSleeper = new Map<string, string>()
/** Who is on each active roster, and who was known to be out before game day. */
const rosterOf = new Map<string, { team: string; position: string }>()
const out = new Set<string>()
for (const y of YEARS) {
  for (const r of parseCsv(read(`roster_weekly_${y}.csv`))) {
    if (!r.gsis_id) continue
    if (r.pfr_id) gsisOfPfr.set(r.pfr_id, r.gsis_id)
    if (r.sleeper_id) gsisOfSleeper.set(r.sleeper_id, r.gsis_id)
    // Game-day inactives are only announced 90 minutes before kickoff, so they still count as available here.
    if (r.game_type === 'REG' && (r.status === 'ACT' || r.status === 'INA')) rosterOf.set(gkey(r.gsis_id, y, Number(r.week)), { team: teamCode(r.team!), position: r.position! })
  }
  for (const r of parseCsv(read(`injuries_${y}.csv`))) {
    if (r.game_type === 'REG' && (r.report_status === 'Out' || r.report_status === 'Doubtful')) out.add(gkey(r.gsis_id!, y, Number(r.week)))
  }
}
const snaps = new Map<string, number>()
for (const y of YEARS) for (const r of parseCsv(read(`snap_counts_${y}.csv`))) {
  const id = gsisOfPfr.get(r.pfr_player_id!)
  if (id && r.game_type === 'REG') snaps.set(gkey(id, y, Number(r.week)), Number(r.offense_pct) || 0)
}
const players = (JSON.parse(readFileSync('public/data/players.json', 'utf8')) as { players: Player[] }).players
const current = new Map(players.map((p) => [p.id, p]))

interface Raw { player_id: string; stats: StatLine }
async function sleeper(season: number, week: number): Promise<Raw[]> {
  const file = join(folder!, `sleeper_${season}_${week}.json`)
  if (!existsSync(file)) {
    const q = ['QB', 'RB', 'WR', 'TE'].map((p) => `position[]=${p}`).join('&')
    const res = await fetch(`https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&${q}`)
    if (!res.ok) throw new Error(`Projections ${season} week ${week}: ${res.status}`)
    writeFileSync(file, await res.text())
  }
  return (JSON.parse(readFileSync(file, 'utf8')) as Raw[]).filter((r) => 'pts_ppr' in r.stats)
}

// ---- One row per projected player-week ----
interface Past { g: PlayerGame; w: number; snap: number | null; x: { rushTd: number; recTd: number; rec: number; recYd: number } }
interface Row {
  season: number; week: number; id: string; name: string; position: Skill; team: string
  sleeper: number; actual: number; games: number
  past: Past[]; norms: Norms; matchup: Matchup
  /** Change in volume left by teammates since this player's own past games: [same position, other positions]. */
  freed: Record<Volume, [number, number]>
  /** This player's share of what remains, before the evening-out setting. */
  mine: Record<Volume, number>; group: Record<Volume, [number, number]>; count: [number, number]
}

const order = (a: PlayerGame, b: PlayerGame) => b.season - a.season || b.week - a.week
const weightOf = (g: PlayerGame, i: number, season: number) => 0.5 ** (i / PARAMS.halfLife) * (g.season < season ? PARAMS.lastSeason : 1)

async function rowsFor(season: number, week: number): Promise<Row[]> {
  const model = buildModel(stats, games, season, week)
  const expected = new Map<string, Record<Volume, number> & { position: Skill; now: string | null }>()
  const byTeam = new Map<string, Set<string>>()
  const recent = new Map<string, PlayerGame[]>()
  for (const [id, h] of model.history) {
    const list = [...h].sort(order).slice(0, 24)
    recent.set(id, list)
    const total = list.reduce((a, g, i) => a + weightOf(g, i, season), 0)
    const e = Object.fromEntries(VOLUMES.map((v) => [v, list.reduce((a, g, i) => a + weightOf(g, i, season) * g[v], 0) / total])) as Record<Volume, number>
    const spot = rosterOf.get(gkey(id, season, week))
    const now = spot && !out.has(gkey(id, season, week)) ? spot.team : null
    expected.set(id, { ...e, position: list[0]!.position, now })
    for (const t of new Set([...list.map((g) => g.team), ...(now ? [now] : [])])) byTeam.set(t, (byTeam.get(t) ?? new Set()).add(id))
  }
  const played = new Map<string, string>()
  for (const list of model.history.values()) for (const g of list) played.set(gkey(g.id, g.season, g.week), g.team)

  const result: Row[] = []
  for (const r of await sleeper(season, week)) {
    // 2025 and 2026 use the same players as the existing backtest. Earlier years add players who have since retired.
    const p = current.get(r.player_id)
    const id = p?.gsisId ?? (season < 2025 ? gsisOfSleeper.get(r.player_id) : undefined)
    const real = id && actualOf.get(gkey(id, season, week))
    const list = id && recent.get(id)
    if (!id || !real || !list) continue
    const position = p?.positions[0] ?? list[0]!.position
    if (!isSkill(position)) continue
    const outside = score(r.stats, PPR, position)
    if (outside < 3) continue
    const last = list[0]!.team
    const team = rosterOf.get(gkey(id, season, week))?.team ?? last
    const past: Past[] = list.map((g, i) => {
      const u = usage[gkey(id, g.season, g.week)]
      return { g, w: weightOf(g, i, season), snap: snaps.get(gkey(id, g.season, g.week)) ?? null, x: u ?? { rushTd: 0, recTd: 0, rec: 0, recYd: 0 } }
    })
    const freed: Row['freed'] = { attempts: [0, 0], carries: [0, 0], targets: [0, 0] }
    const group: Row['group'] = { attempts: [0, 0], carries: [0, 0], targets: [0, 0] }
    const count: [number, number] = [0, 0]
    const here = past.filter((x) => x.g.team === team && x.g.season === season)
    const total = here.reduce((a, x) => a + x.w, 0)
    const e = expected.get(id)!
    for (const other of byTeam.get(team) ?? []) {
      const o = expected.get(other)!
      const side = o.position === position ? 0 : 1
      const now = other === id || o.now === team
      if (now) { count[side]++; for (const v of VOLUMES) group[v][side] += o[v] }
      if (other === id || total === 0) continue
      const before = here.reduce((a, x) => a + (played.get(gkey(other, x.g.season, x.g.week)) === team ? x.w : 0), 0) / total
      for (const v of VOLUMES) freed[v][side] += o[v] * (before - (now ? 1 : 0))
    }
    result.push({
      season, week, id, name: real.name, position, team, sleeper: outside, actual: score(real.stats, PPR, position), games: list.length,
      past, norms: model.norms[position], matchup: model.matchup(position, last, week), freed, mine: { attempts: e.attempts, carries: e.carries, targets: e.targets }, group, count,
    })
  }
  return result
}

const every: Row[] = []
for (const s of test ? [...TRAIN, 2026] : TRAIN) for (let w = 2; w <= (s === 2026 ? lastWeek : 17); w++) every.push(...await rowsFor(s, w))
/** The pool the existing backtest uses. Settings are only ever chosen on this one. */
const rows = every.filter((r) => r.sleeper >= 7)
/** Bench and waiver players, scored with the same settings. */
const deep = every.filter((r) => r.sleeper < 7)

// ---- The estimate, with each change on a dial that is off at zero ----
interface Dials {
  /** Share of freed work passed on: carries, targets at the same position, targets elsewhere, pass attempts. */
  carries: number; same: number; cross: number; attempts: number
  /** Evens out who gets it: 0 follows current workload. */
  even: number
  /** How far to trust where touches happened instead of what they produced. */
  xTd: number; xRec: number; xYds: number
  /** Weight on volume rebuilt from recent snap share, and how fast old snaps fade. */
  snap: number; snapHalf: number
}
const OFF: Dials = { carries: 0, same: 0, cross: 0, attempts: 0, even: 1, xTd: 0, xRec: 0, xYds: 0, snap: 0, snapHalf: 3 }
const RATES = {
  pass_yd: ['attempts', 200], pass_td: ['attempts', 350], pass_int: ['attempts', 500],
  rush_yd: ['carries', 100], rush_td: ['carries', 120],
  rec: ['targets', 40], rec_yd: ['targets', 60], rec_td: ['targets', 120],
} as const
const RARE = ['pass_2pt', 'rush_2pt', 'rec_2pt', 'fum', 'fum_lost', 'st_td']

function estimate(r: Row, d: Dials): number {
  const total = r.past.reduce((a, x) => a + x.w, 0)
  const vol = {} as Record<Volume, number>
  for (const v of VOLUMES) vol[v] = r.past.reduce((a, x) => a + x.w * x.g[v], 0)
  if (d.snap > 0) {
    const seen = r.past.filter((x) => x.snap !== null && x.snap > 0)
    const w = seen.map((x, i) => 0.5 ** (i / d.snapHalf) * (x.g.season < r.season ? PARAMS.lastSeason : 1))
    const all = seen.reduce((a, x) => a + x.w * x.snap!, 0)
    if (seen.length) {
      const share = seen.reduce((a, x, i) => a + w[i]! * x.snap!, 0) / w.reduce((a, b) => a + b, 0)
      for (const v of VOLUMES) vol[v] = (1 - d.snap) * vol[v] + d.snap * total * share * (seen.reduce((a, x) => a + x.w * x.g[v], 0) / all)
    }
  }
  for (const v of VOLUMES) vol[v] = (vol[v] + PARAMS.priorGames * r.norms.volume[v]) / (total + PARAMS.priorGames)
  const give = (v: Volume, side: 0 | 1, c: number) => {
    if (c === 0) return
    const crowd = side === 0 ? r.group[v][0] + d.even * r.count[0] : r.group[v][0] + r.group[v][1] + d.even * (r.count[0] + r.count[1])
    vol[v] += c * r.freed[v][side] * (r.mine[v] + d.even) / Math.max(crowd, 0.01)
  }
  give('attempts', 0, r.position === 'QB' ? d.attempts : 0)
  give('carries', 0, r.position === 'RB' ? d.carries : 0)
  if (r.position !== 'QB') { give('targets', 0, d.same); give('targets', 1, d.cross) }
  const line: StatLine = {}
  const mix = (a: number, x: number, m: number) => (1 - m) * a + m * x
  for (const [key, [v, prior]] of Object.entries(RATES)) {
    const made = r.past.reduce((a, x) => {
      const s = x.g.stats[key] ?? 0
      if (key === 'rush_td') return a + mix(s, x.x.rushTd, d.xTd)
      if (key === 'rec_td') return a + mix(s, x.x.recTd, d.xTd)
      if (key === 'rec') return a + mix(s, x.x.rec, d.xRec)
      if (key === 'rec_yd') return a + mix(s, x.x.recYd, d.xYds)
      return a + s
    }, 0)
    const n = r.past.reduce((a, x) => a + x.g[v], 0)
    line[key] = Math.max(0, vol[v]) * (made + prior * r.norms.rates[key as keyof Norms['rates']]) / (n + prior)
  }
  for (const k of RARE) line[k] = r.norms.rare[k] ?? 0
  return score(applyMatchup(line, r.matchup), PPR, r.position)
}

// With everything off this must equal the live estimate.
for (const r of rows.slice(0, 500)) {
  const live = score(applyMatchup(baseLine(r.past.map((x) => x.g), r.norms, r.season)!, r.matchup), PPR, r.position)
  if (Math.abs(live - estimate(r, OFF)) > 1e-9) throw new Error('The copy no longer matches src/core/estimate.ts.')
}

// ---- Scoring ----
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)
const blend = (r: Row, own: number, share = 0.4) => r.sleeper * (1 - share) + own * share
type Guess = (r: Row) => number
const miss = (list: Row[], f: Guess) => mean(list.map((r) => Math.abs(f(r) - r.actual)))
const rmse = (list: Row[], f: Guess) => Math.sqrt(mean(list.map((r) => (f(r) - r.actual) ** 2)))
/** Close calls: same week and position, Sleeper within 3 points. How often did the higher number score more? */
function calls(list: Row[], f: Guess): number {
  let right = 0, n = 0
  for (const g of Map.groupBy(list, (r) => `${r.season}-${r.week}-${r.position}`).values()) {
    const v = g.map(f)
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      if (Math.abs(g[i]!.sleeper - g[j]!.sleeper) > 3 || g[i]!.actual === g[j]!.actual) continue
      n++
      if ((v[i]! > v[j]!) === (g[i]!.actual > g[j]!.actual)) right++
    }
  }
  return right / Math.max(1, n)
}
/** 95% range for the change in average miss, redrawing whole weeks. Negative is better. */
function range(list: Row[], a: Guess, b: Guess): [number, number] {
  const weeks = [...Map.groupBy(list, (r) => `${r.season}-${r.week}`).values()].map((g) => [g.reduce((s, r) => s + Math.abs(a(r) - r.actual) - Math.abs(b(r) - r.actual), 0), g.length] as const)
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const draws = Array.from({ length: 4000 }, () => {
    let s = 0, n = 0
    for (let i = 0; i < weeks.length; i++) { const [x, y] = weeks[Math.floor(random() * weeks.length)]!; s += x; n += y }
    return s / n
  }).sort((x, y) => x - y)
  return [draws[100]!, draws[3899]!]
}

/** Tries each dial in turn until nothing improves the estimate's own average miss. */
const GRID: Partial<Record<keyof Dials, number[]>> = {
  carries: [0, 0.2, 0.4, 0.6, 0.8, 1], same: [0, 0.2, 0.4, 0.6, 0.8, 1], cross: [0, 0.2, 0.4, 0.6, 0.8, 1], attempts: [0, 0.25, 0.5, 0.75, 1], even: [0, 1, 3],
  xTd: [0, 0.25, 0.5, 0.75, 1], xRec: [0, 0.25, 0.5, 0.75, 1], xYds: [0, 0.25, 0.5, 0.75, 1], snap: [0, 0.25, 0.5, 0.75, 1], snapHalf: [1.5, 3, 6],
}
function fit(list: Row[], start: Dials, keys: (keyof Dials)[]): Dials {
  let best = start, low = miss(list, (r) => estimate(r, best))
  for (let pass = 0; pass < 4; pass++) {
    const before = low
    for (const k of keys) for (const v of GRID[k]!) {
      const d = { ...best, [k]: v }
      const m = miss(list, (r) => estimate(r, d))
      if (m < low - 1e-6) { low = m; best = d }
    }
    if (low === before) break
  }
  return best
}
const TEAM: (keyof Dials)[] = ['carries', 'same', 'cross', 'attempts', 'even']
const USE: (keyof Dials)[] = ['xTd', 'xRec', 'xYds', 'snap', 'snapHalf']

type Shares = (r: Row) => number
const STEPS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
const BUCKETS: Record<string, (r: Row) => string> = {
  one: () => 'all',
  position: (r) => r.position,
  history: (r) => (r.games < 6 ? 'under 6' : r.games < 14 ? '6 to 13' : '14+'),
}
/** Own-estimate share per bucket. Each is pulled toward the overall share by 500 player-weeks. */
function shares(list: Row[], own: Guess, by: string): { of: Shares; table: Record<string, number> } {
  const key = BUCKETS[by]!
  const loss = (l: Row[], s: number) => l.reduce((a, r) => a + Math.abs(blend(r, own(r), s) - r.actual), 0)
  const all = STEPS.map((s) => loss(list, s) / list.length)
  const table: Record<string, number> = {}
  for (const [k, g] of Map.groupBy(list, key)) {
    const l = STEPS.map((s, i) => loss(g, s) + 500 * all[i]!)
    table[k] = STEPS[l.indexOf(Math.min(...l))]!
  }
  return { of: (r) => table[key(r)] ?? 0.4, table }
}

const cached = (d: Dials): Guess => {
  const memo = new Map<Row, number>()
  return (r) => { let v = memo.get(r); if (v === undefined) memo.set(r, (v = estimate(r, d))); return v }
}
const now: Guess = cached(OFF)
const today: Guess = (r) => blend(r, now(r))

function report(title: string, list: Row[], entries: [string, Guess, Guess | null][]) {
  console.log(`\n${title}: ${list.length} player-weeks`)
  for (const [name, f, own] of entries) {
    const [lo, hi] = range(list, f, today)
    console.log(`  ${name.padEnd(34)} own ${own ? miss(list, own).toFixed(3) : '     '}  blend ${miss(list, f).toFixed(3)}  change ${(miss(list, f) - miss(list, today)).toFixed(3)} [${lo.toFixed(3)}, ${hi.toFixed(3)}]  rmse ${rmse(list, f).toFixed(3)}  calls ${(calls(list, f) * 100).toFixed(1)}%`)
  }
}

function variants(fitOn: Row[], show: boolean): [string, Guess, Guess | null][] {
  const a = fit(fitOn, OFF, TEAM), b = fit(fitOn, OFF, USE), c = fit(fitOn, fit(fitOn, a, USE), [...TEAM, ...USE])
  const [A, B, C] = [cached(a), cached(b), cached(c)]
  if (show) for (const [n, d] of [['teammates', a], ['usage', b], ['both', c]] as const) console.log(n, JSON.stringify(d))
  const mix = (own: Guess, by: string, label: string): [string, Guess, Guess] => {
    const s = shares(fitOn, own, by)
    if (show) console.log(label, JSON.stringify(s.table))
    return [label, (r) => blend(r, own(r), s.of(r)), own]
  }
  return [
    ['Sleeper alone', (r) => r.sleeper, null],
    ['Today (60/40)', today, now],
    ['1 Injured teammates', (r) => blend(r, A(r)), A],
    ['2 Better usage', (r) => blend(r, B(r)), B],
    ['1 + 2', (r) => blend(r, C(r)), C],
    mix(now, 'position', '3 Blend by position'),
    mix(now, 'history', '3 Blend by games played'),
    mix(C, 'one', '1 + 2, one refit share'),
    mix(C, 'position', '1 + 2 + 3 by position'),
    mix(C, 'history', '1 + 2 + 3 by games played'),
  ]
}

const train = rows.filter((r) => r.season < 2026)
const affected = (r: Row) => (r.position === 'QB' ? 0 : r.position === 'RB' ? r.freed.carries[0] : r.freed.targets[0] + r.freed.targets[1])
const hit = (list: Row[]) => list.filter((r) => affected(r) >= 5)

if (!test) {
  // Settings are picked on two seasons and scored on the third, so no season grades its own settings.
  const held = TRAIN.map((s) => ({ list: train.filter((r) => r.season === s), v: variants(train.filter((r) => r.season !== s), false) }))
  const pooled = held[0]!.v.map(([name], i): [string, Guess, Guess | null] => {
    const pick = (r: Row) => held.find((h) => h.list[0]!.season === r.season)!.v[i]!
    return [name, (r) => pick(r)[1](r), held[0]!.v[i]![2] ? (r) => pick(r)[2]!(r) : null]
  })
  report('2023 to 2025, each season scored with settings from the other two', train, pooled)
  report('  of which: teammates left at least 5 carries or targets', hit(train), pooled)
}

console.log('\nSettings from all three seasons')
const final = variants(train, true)
if (test) {
  const t = rows.filter((r) => r.season === 2026)
  report(`2026 weeks 2 to ${lastWeek}, never used to choose anything`, t, final)
  report('  of which: teammates left at least 5 carries or targets', hit(t), final)
  report('2026 bench and waiver players, projected 3 to 7 by Sleeper', deep.filter((r) => r.season === 2026), final)
  report('  of which: teammates left at least 5 carries or targets', hit(deep.filter((r) => r.season === 2026)), final)
  for (const p of ['QB', 'RB', 'WR', 'TE']) report(`  ${p}`, t.filter((r) => r.position === p), final)
}
