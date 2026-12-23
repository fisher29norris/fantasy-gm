/**
 * Recalculates every finished week with the app's scoring engine and compares it with Sleeper's player scores.
 * Usage: node scripts/research/check-scoring.ts <league IDs...>   (run `npm run data` first)
 */
import { readFileSync } from 'node:fs'
import { SKILL } from '../../src/core/estimate.ts'
import { Projector } from '../../src/core/project.ts'
import type { SeasonFile } from '../../src/data/files.ts'
import type { Player } from '../../src/core/types.ts'
import { fetchSleeper, type RawLeague } from '../../src/platforms/sleeper/index.ts'
import { parseSettings } from '../../src/platforms/sleeper/settings.ts'

const read = <T,>(f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T
const players = new Map(read<{ players: Player[] }>('players.json').players.map((p) => [p.id, p]))
const season = read<SeasonFile>('season.json')
let same = 0
const wrong: string[] = []
for (const id of process.argv.slice(2)) {
  const rules = parseSettings(await fetchSleeper<RawLeague>(`/league/${id}`)).scoring
  const projector = new Projector(season, new Map(), rules, season.week)
  for (let week = 1; week < season.week; week++) {
    for (const team of await fetchSleeper<{ players_points: Record<string, number> | null }[]>(`/league/${id}/matchups/${week}`)) {
      for (const [pid, points] of Object.entries(team.players_points ?? {})) {
        const p = players.get(pid)
        if (!p || !SKILL.some((s) => s === p.positions[0])) continue
        const mine = projector.results(p).find((r) => r.week === week)?.points ?? 0
        if (Math.abs(mine - points) < 0.06) same++
        else wrong.push(`week ${week} ${p.name} (${p.team ?? 'no team'}): Sleeper ${points}, app ${mine.toFixed(2)}`)
      }
    }
  }
}
console.log(`${same} match, ${wrong.length} differ`)
console.log(wrong.join('\n'))
