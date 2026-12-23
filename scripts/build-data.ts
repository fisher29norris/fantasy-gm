/**
 * Downloads the large public NFL files and writes small ones to public/data.
 * Output holds public NFL data only: never league data, usernames or secrets.
 * Any failed download stops the run, so the last good deployment stays live.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import Papa from 'papaparse'
import type { Player } from '../src/core/types.ts'
import type { DataMeta, PlayersFile } from '../src/data/files.ts'
import { buildLookups, matchPlayer, type Row } from './lib/match.ts'

const OUT = 'public/data'
const CACHE = '.cache'
const FANTASY = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF']
const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download'

interface Download { text: string; modified: string | null }

async function get(url: string): Promise<Download> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const modified = res.headers.get('last-modified')
      return { text: await res.text(), modified: modified ? new Date(modified).toISOString() : null }
    } catch (error) {
      if (attempt === 3) throw new Error(`${url} failed: ${String(error)}`)
      await new Promise((r) => setTimeout(r, attempt * 3000))
    }
  }
}

/** Sleeper asks for at most one player-file download a day, so repeat runs reuse a saved copy. */
async function getSleeperPlayers(): Promise<Download> {
  const file = join(CACHE, 'sleeper-players.json')
  const saved = await stat(file).catch(() => null)
  if (saved && Date.now() - saved.mtimeMs < 23 * 3_600_000) {
    return { text: await readFile(file, 'utf8'), modified: saved.mtime.toISOString() }
  }
  const fresh = await get('https://api.sleeper.app/v1/players/nfl')
  await mkdir(CACHE, { recursive: true })
  await writeFile(file, fresh.text)
  return { text: fresh.text, modified: new Date().toISOString() }
}

const csv = (d: Download): Row[] => Papa.parse<Row>(d.text, { header: true, skipEmptyLines: true }).data

interface SleeperPlayer {
  player_id: string; full_name?: string; first_name?: string; last_name?: string
  position?: string | null; fantasy_positions?: string[] | null; active?: boolean; team?: string | null
  age?: number | null; years_exp?: number | null; injury_status?: string | null; injury_body_part?: string | null
  search_rank?: number | null; depth_chart_position?: string | null; depth_chart_order?: number | null
  gsis_id?: string | null; sportradar_id?: string | null; espn_id?: number | null
  rotowire_id?: number | null; yahoo_id?: number | null
}

const state = JSON.parse((await get('https://api.sleeper.app/v1/state/nfl')).text) as { season: string }
const [sleeper, roster, nflPlayers, ids] = await Promise.all([
  getSleeperPlayers(),
  get(`${NFLVERSE}/rosters/roster_${state.season}.csv`),
  get(`${NFLVERSE}/players/players.csv`),
  get('https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv'),
])

const lookups = buildLookups([csv(roster), csv(ids), csv(nflPlayers)])
const conflicts: DataMeta['players']['conflicts'] = []

const players: Player[] = Object.values(JSON.parse(sleeper.text) as Record<string, SleeperPlayer>)
  .filter((p) => p.active && [p.position, ...(p.fantasy_positions ?? [])].some((x) => x && FANTASY.includes(x)))
  .map((p): Player => {
    const name = p.full_name ?? `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()
    const positions = (p.fantasy_positions ?? []).filter((x) => FANTASY.includes(x))
    if (positions.length === 0 && p.position) positions.push(p.position)
    const { gsisId, conflict } = positions[0] === 'DEF' ? { gsisId: null, conflict: false } : matchPlayer(p, lookups)
    if (conflict) conflicts.push({ id: p.player_id, name })
    return {
      id: p.player_id, name, positions, team: p.team ?? null, age: p.age ?? null, yearsExp: p.years_exp ?? null,
      injury: p.injury_status || null, injuryPart: p.injury_body_part || null,
      searchRank: p.search_rank && p.search_rank < 9_999_999 ? p.search_rank : null,
      depthPosition: p.depth_chart_position ?? null, depthOrder: p.depth_chart_order ?? null, gsisId,
    }
  })
  .sort((a, b) => (a.searchRank ?? Infinity) - (b.searchRank ?? Infinity))

// Two Sleeper entries pointing at one NFL player means at least one is wrong, so neither is trusted.
const claims = Map.groupBy(players.filter((p) => p.gsisId), (p) => p.gsisId)
for (const group of claims.values()) {
  if (group.length < 2) continue
  for (const p of group) {
    p.gsisId = null
    conflicts.push({ id: p.id, name: p.name })
  }
}

if (players.length < 1500) throw new Error(`Only ${players.length} players found. The Sleeper file may have changed.`)

const people = players.filter((p) => p.positions[0] !== 'DEF')
const generatedAt = new Date().toISOString()
const meta: DataMeta = {
  generatedAt,
  sources: [
    { name: 'Sleeper player file', url: 'https://docs.sleeper.com', updatedAt: sleeper.modified, detail: 'Names, teams, injury status, depth chart order' },
    { name: 'nflverse rosters', url: 'https://github.com/nflverse/nflverse-data', updatedAt: roster.modified, detail: 'Player ID matching' },
    { name: 'nflverse players', url: 'https://github.com/nflverse/nflverse-data', updatedAt: nflPlayers.modified, detail: 'Player ID matching' },
    { name: 'DynastyProcess IDs', url: 'https://github.com/dynastyprocess/data', updatedAt: ids.modified, detail: 'Player ID matching. Updated weekly; the source gives no exact time.' },
  ],
  players: { total: people.length, withStatsId: people.filter((p) => p.gsisId).length, conflicts },
}
const file: PlayersFile = { generatedAt, players }

await mkdir(OUT, { recursive: true })
await writeFile(join(OUT, 'players.json'), JSON.stringify(file))
await writeFile(join(OUT, 'meta.json'), JSON.stringify(meta))
console.log(`${players.length} players, ${meta.players.withStatsId} of ${people.length} matched, ${conflicts.length} conflicts`)
