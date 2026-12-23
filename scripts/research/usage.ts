/**
 * Shrinks play-by-play into expected touchdowns, catches and yards per player-game, for improve.ts.
 * Usage: node scripts/research/usage.ts <data folder>   (needs pbp_<year>.csv.gz for 2022 to 2026)
 * Touchdown odds by field position come from 2022 to 2025 only, so 2026 stays unseen.
 */
import { createReadStream, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createGunzip } from 'node:zlib'
import Papa from 'papaparse'

const folder = process.argv[2]
if (!folder) throw new Error('Pass the data folder.')

interface Play { id: string; season: number; week: number; kind: 'carry' | 'target'; bucket: string; td: number; rec: number; yards: number }
const zone = (y: number) => (y <= 5 ? String(y) : y <= 10 ? '6-10' : y <= 20 ? '11-20' : y <= 40 ? '21-40' : '41+')

function season(year: number): Promise<Play[]> {
  const plays: Play[] = []
  return new Promise((resolve, reject) => {
    const input = createReadStream(join(folder!, `pbp_${year}.csv.gz`)).pipe(createGunzip())
    Papa.parse<Record<string, string>>(input as never, {
      header: true, skipEmptyLines: true,
      step: ({ data: r }) => {
        if (r.season_type !== 'REG' || r.two_point_attempt === '1') return
        const y = Number(r.yardline_100)
        const base = { season: year, week: Number(r.week) }
        if (r.rusher_player_id && r.rush_attempt === '1') {
          plays.push({ ...base, id: r.rusher_player_id, kind: 'carry', bucket: `c${zone(y)}`, td: Number(r.rush_touchdown) || 0, rec: 0, yards: 0 })
        } else if (r.receiver_player_id && r.pass_attempt === '1') {
          const air = Number(r.air_yards) || 0
          const cp = r.cp ? Number(r.cp) : Number(r.complete_pass) || 0
          const after = r.xyac_mean_yardage ? Number(r.xyac_mean_yardage) : 0
          const depth = air >= y ? 'end' : air >= 15 ? 'deep' : 'short'
          plays.push({ ...base, id: r.receiver_player_id, kind: 'target', bucket: `t${zone(y)}${depth}`, td: Number(r.pass_touchdown) || 0, rec: cp, yards: cp * (air + after) })
        }
      },
      complete: () => resolve(plays), error: reject,
    })
  })
}

const all = (await Promise.all([2022, 2023, 2024, 2025, 2026].map(season))).flat()
const odds = new Map<string, [number, number]>()
for (const p of all) {
  if (p.season > 2025) continue
  const o = odds.get(p.bucket) ?? [0, 0]
  odds.set(p.bucket, [o[0] + p.td, o[1] + 1])
}
const out: Record<string, { rushTd: number; recTd: number; rec: number; recYd: number; carries: number; targets: number }> = {}
for (const p of all) {
  const u = (out[`${p.id}-${p.season}-${p.week}`] ??= { rushTd: 0, recTd: 0, rec: 0, recYd: 0, carries: 0, targets: 0 })
  const o = odds.get(p.bucket)
  const td = o ? o[0] / o[1] : 0
  if (p.kind === 'carry') { u.rushTd += td; u.carries++ } else { u.recTd += td; u.rec += p.rec; u.recYd += p.yards; u.targets++ }
}
writeFileSync(join(folder, 'usage.json'), JSON.stringify(out))
for (const [k, [a, b]] of [...odds].sort()) console.log(k, b, (a / b).toFixed(3))
for (const y of [2022, 2024, 2026]) {
  const rows = all.filter((p) => p.season === y)
  console.log(y, 'carries', rows.filter((p) => p.kind === 'carry').length, 'targets', rows.filter((p) => p.kind === 'target').length)
}
