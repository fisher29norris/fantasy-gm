/**
 * Replays past weeks using only what was known beforehand, and compares against simple baselines.
 * Usage: node scripts/research/backtest.ts <data folder> [league IDs...]
 * League IDs are passed in, never stored here. Results are printed as totals only.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyMatchup, baseLine, isSkill } from '../../src/core/estimate.ts'
import { optimize } from '../../src/core/optimizer.ts'
import { OWN_SHARE } from '../../src/core/project.ts'
import { score, type StatLine } from '../../src/core/scoring.ts'
import type { Player, ScoringRule } from '../../src/core/types.ts'
import { fetchSleeper, type RawLeague, type RawMatchup } from '../../src/platforms/sleeper/index.ts'
import { parseSettings } from '../../src/platforms/sleeper/settings.ts'
import { buildModel, parseGames, parseStats } from '../lib/nflverse.ts'

const [folder, ...leagueIds] = process.argv.slice(2)
if (!folder) throw new Error('Pass the data folder.')
const read = (f: string) => readFileSync(join(folder, f), 'utf8')
const stats = [2024, 2025, 2026].flatMap((y) => parseStats(read(`stats_player_week_${y}.csv`)))
const games = parseGames(read('games.csv'), [2024, 2025, 2026])
const players = (JSON.parse(readFileSync('public/data/players.json', 'utf8')) as { players: Player[] }).players
const byId = new Map(players.map((p) => [p.id, p]))
const lastWeek = Math.max(...stats.filter((g) => g.season === 2026).map((g) => g.week))

interface Projection { player_id: string; stats: StatLine }
async function sleeper(season: number, week: number): Promise<Map<string, StatLine>> {
  const file = join(folder!, `sleeper_${season}_${week}.json`)
  if (!existsSync(file)) {
    const q = ['QB', 'RB', 'WR', 'TE'].map((p) => `position[]=${p}`).join('&')
    const res = await fetch(`https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&${q}`)
    if (!res.ok) throw new Error(`Projections ${season} week ${week}: ${res.status}`)
    writeFileSync(file, await res.text())
  }
  const rows = JSON.parse(readFileSync(file, 'utf8')) as Projection[]
  return new Map(rows.filter((r) => 'pts_ppr' in r.stats).map((r) => [r.player_id, r.stats]))
}

const PPR: ScoringRule[] = Object.entries({ pass_yd: 0.04, pass_td: 4, pass_int: -1, pass_2pt: 2, rush_yd: 0.1, rush_td: 6, rush_2pt: 2, rec: 1, rec_yd: 0.1, rec_td: 6, rec_2pt: 2, fum_lost: -2 })
  .map(([key, points]) => ({ key, points, label: key, understood: true }))
const actualOf = new Map(stats.map((g) => [`${g.id}-${g.season}-${g.week}`, g]))
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)

interface Line { own: StatLine | null; average: StatLine | null; sleeper: StatLine | null }
async function week(season: number, w: number): Promise<(p: Player) => Line> {
  const model = buildModel(stats, games, season, w)
  const outside = await sleeper(season, w)
  return (p) => {
    const history = p.gsisId ? model.history.get(p.gsisId) : undefined
    const position = p.positions[0]
    if (!history || !isSkill(position)) return { own: null, average: null, sleeper: outside.get(p.id) ?? null }
    const base = baseLine(history, model.norms[position], season)
    const team = [...history].sort((a, b) => b.season - a.season || b.week - a.week)[0]!.team
    const current = history.filter((g) => g.season === season)
    const pool = current.length ? current : history
    const average: StatLine = {}
    for (const g of pool) for (const [k, v] of Object.entries(g.stats)) average[k] = (average[k] ?? 0) + v / pool.length
    return { own: base && applyMatchup(base, model.matchup(position, team, w)), average, sleeper: outside.get(p.id) ?? null }
  }
}

// Part 1: how far off is each projection? The pool is set by the pre-game projection, never by the result.
const blends = [0, 0.15, 0.3, 0.5, 0.7]
for (const season of [2025, 2026]) {
  const errors = new Map<string, number[]>()
  const add = (k: string, e: number) => errors.set(k, [...(errors.get(k) ?? []), e])
  for (let w = 2; w <= (season === 2026 ? lastWeek : 17); w++) {
    const lines = await week(season, w)
    for (const p of players) {
      const actual = p.gsisId && actualOf.get(`${p.gsisId}-${season}-${w}`)
      const l = lines(p)
      if (!actual || !l.own || !l.sleeper || !l.average) continue
      const f = (x: StatLine) => score(x, PPR, p.positions[0]!)
      const [own, out, avg, real] = [f(l.own), f(l.sleeper), f(l.average), f(actual.stats)]
      if (out < 7) continue
      add('season average', Math.abs(avg - real)); add('own estimate', Math.abs(own - real))
      for (const b of blends) add(`Sleeper with ${b * 100}% own`, Math.abs(out * (1 - b) + own * b - real))
    }
  }
  console.log(`\n${season}: average miss in PPR points, ${errors.get('own estimate')!.length} player-weeks`)
  for (const [k, v] of errors) console.log(`  ${k}: ${mean(v).toFixed(3)}`)
}

// Part 2: would the optimizer's lineups have scored more than the ones managers set?
for (const id of leagueIds) {
  const settings = parseSettings(await fetchSleeper<RawLeague>(`/league/${id}`))
  const totals = { blend: [] as number[], own: [] as number[], average: [] as number[], manager: [] as number[], perfect: [] as number[] }
  let beat = 0, lost = 0
  for (let w = 2; w <= lastWeek; w++) {
    const lines = await week(2026, w)
    for (const team of await fetchSleeper<(RawMatchup & { players: string[]; players_points: Record<string, number> })[]>(`/league/${id}/matchups/${w}`)) {
      const roster = (team.players ?? []).flatMap((x) => byId.get(x) ?? [])
      const real = (x: string | null) => (x ? (team.players_points[x] ?? 0) : 0)
      const pick = (value: (l: Line, p: Player) => number) =>
        optimize(settings.starters, roster.map((p) => ({ id: p.id, positions: p.positions, points: value(lines(p), p) }))).slots.reduce((a, x) => a + real(x), 0)
      const f = (x: StatLine | null, p: Player) => (x ? score(x, settings.scoring, p.positions[0]!) : 0)
      const manager = (team.starters ?? []).reduce((a, x) => a + real(x), 0)
      const blend = pick((l, p) => (l.sleeper ? (l.own ? f(l.sleeper, p) * (1 - OWN_SHARE) + f(l.own, p) * OWN_SHARE : f(l.sleeper, p)) : 0))
      totals.blend.push(blend); totals.manager.push(manager)
      totals.own.push(pick((l, p) => f(l.own, p))); totals.average.push(pick((l, p) => f(l.average, p)))
      totals.perfect.push(pick((_, p) => real(p.id)))
      if (blend > manager + 0.001) beat++
      if (blend < manager - 0.001) lost++
    }
  }
  console.log(`\nLeague ${leagueIds.indexOf(id) + 1}: ${totals.manager.length} team-weeks, average points`)
  for (const [k, v] of Object.entries(totals)) console.log(`  ${k}: ${mean(v).toFixed(1)}`)
  console.log(`  app lineup better ${beat}, worse ${lost}, same ${totals.manager.length - beat - lost}`)
}
