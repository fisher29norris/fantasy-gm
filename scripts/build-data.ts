/**
 * Downloads the large public NFL files and writes small ones to public/data.
 * Output holds public NFL data only: never league data, usernames or secrets.
 * Any failed download stops the run, so the last good deployment stays live.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parquetReadObjects } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'
import type { Player } from '../src/core/types.ts'
import { baseLine, SKILL } from '../src/core/estimate.ts'
import { STAT_KEYS, type StatLine } from '../src/core/scoring.ts'
import { packWork } from '../src/core/teammates.ts'
import type { DataMeta, PlayersFile, SeasonFile } from '../src/data/files.ts'
import { buildLookups, matchPlayer } from './lib/match.ts'
import { buildModel, buildWork, parseCsv, parseGames, parseStats } from './lib/nflverse.ts'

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

/** The release copy sometimes disappears. nflverse keeps the original, with the same columns, in its nfldata repository. */
const getSchedule = () => get(`${NFLVERSE}/schedules/games.csv`).catch((error: unknown) => {
  console.warn(`${String(error)}. Using the nfldata copy.`)
  return get('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv')
})

interface Contract { gsis_id: string | null; year_signed: number | null; years: number | null; apy: number | null; is_active: boolean | null }

async function getContracts() {
  const res = await fetch(`${NFLVERSE}/contracts/historical_contracts.parquet`, { signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw new Error(`Contracts failed: HTTP ${res.status}`)
  const rows = (await parquetReadObjects({
    file: await res.arrayBuffer(), compressors, columns: ['gsis_id', 'year_signed', 'years', 'apy', 'is_active'],
  })) as unknown as Contract[]
  const latest = new Map<string, NonNullable<Player['contract']>>()
  for (const r of rows) {
    if (!r.is_active || !r.gsis_id || !r.year_signed || !r.years) continue
    if ((latest.get(r.gsis_id)?.signed ?? 0) >= Number(r.year_signed)) continue
    latest.set(r.gsis_id, { signed: Number(r.year_signed), years: Number(r.years), perYear: Math.round((r.apy ?? 0) * 10) / 10 })
  }
  const modified = res.headers.get('last-modified')
  return { latest, modified: modified ? new Date(modified).toISOString() : null }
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

const csv = (d: Download) => parseCsv(d.text)

interface SleeperPlayer {
  player_id: string; full_name?: string; first_name?: string; last_name?: string
  position?: string | null; fantasy_positions?: string[] | null; active?: boolean; team?: string | null
  age?: number | null; birth_date?: string | null; years_exp?: number | null; injury_status?: string | null; injury_body_part?: string | null
  search_rank?: number | null; depth_chart_position?: string | null; depth_chart_order?: number | null
  gsis_id?: string | null; sportradar_id?: string | null; espn_id?: number | null
  rotowire_id?: number | null; yahoo_id?: number | null
}

const state = JSON.parse((await get('https://api.sleeper.app/v1/state/nfl')).text) as { season: string; season_type: string; week: number }
const season = Number(state.season)
// Early in the league year the new season's stats file doesn't exist yet. Last season's must.
const statsFile = (year: number) => get(`${NFLVERSE}/stats_player/stats_player_week_${year}.csv`)
const [stats, lastStats, schedule, contracts] = await Promise.all([
  state.season_type === 'regular' && state.week > 1 ? statsFile(season) : statsFile(season).catch(() => null),
  statsFile(season - 1),
  getSchedule(),
  getContracts(),
])
const [sleeper, roster, nflPlayers, ids] = await Promise.all([
  getSleeperPlayers(),
  get(`${NFLVERSE}/rosters/roster_${state.season}.csv`),
  get(`${NFLVERSE}/players/players.csv`),
  get('https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv'),
])

const nflRows = csv(nflPlayers)
const draftPicks = new Map(nflRows.filter((r) => r.gsis_id && r.draft_pick).map((r) => [r.gsis_id!, Number(r.draft_pick)]))
const rosterRows = csv(roster)
const lookups = buildLookups([rosterRows, csv(ids), nflRows])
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
      id: p.player_id, name, positions, team: p.team ?? null, age: p.age ?? null, birthDate: p.birth_date || null, yearsExp: p.years_exp ?? null,
      injury: p.injury_status || null, injuryPart: p.injury_body_part || null,
      searchRank: p.search_rank && p.search_rank < 9_999_999 ? p.search_rank : null,
      depthPosition: p.depth_chart_position ?? null, depthOrder: p.depth_chart_order ?? null, gsisId,
      draftPick: null, contract: null,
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

for (const p of players) {
  if (!p.gsisId) continue
  p.draftPick = draftPicks.get(p.gsisId) ?? null
  p.contract = contracts.latest.get(p.gsisId) ?? null
}

if (players.length < 1500) throw new Error(`Only ${players.length} players found. The Sleeper file may have changed.`)

const rounded = (line: StatLine) => STAT_KEYS.map((k) => Math.round((line[k] ?? 0) * 100) / 100)

function buildSeason(generatedAt: string): SeasonFile {
  const wanted = new Map(players.filter((p) => p.gsisId).map((p) => [p.gsisId!, p.positions[0]!]))
  const all = [...parseStats(lastStats.text, wanted), ...(stats ? parseStats(stats.text, wanted) : [])]
  const games = parseGames(schedule.text, [season - 1, season])
  const thisSeason = all.filter((g) => g.season === season)
  // A week counts as finished once the league has moved past it, so half-played weeks aren't treated as history.
  const week = state.season_type === 'regular' ? Math.max(1, state.week) : state.season_type === 'post' ? 19 : 1
  const model = buildModel(all, games, season, week)
  const out: SeasonFile = {
    generatedAt, season, week,
    games: games.filter((g) => g.season === season).map(({ week, home, away, kickoff }) => ({ week, home, away, kickoff })),
    results: {}, last: {}, base: {}, matchups: {}, work: {},
    practice: rosterRows.filter((r) => r.gsis_id && r.status === 'DEV').map((r) => r.gsis_id!),
  }
  const teams = new Map(players.filter((p) => p.gsisId).map((p) => [p.gsisId!, p.team]))
  for (const [id, w] of buildWork(model, season, teams)) out.work![id] = packWork(w)
  for (const g of thisSeason) if (wanted.has(g.id)) (out.results[g.id] ??= []).push([g.week, ...rounded(g.stats)])
  for (const [id, history] of model.history) {
    if (!wanted.has(id)) continue
    const before = history.filter((g) => g.season === season - 1)
    if (before.length) {
      const average = Object.fromEntries(STAT_KEYS.map((k) => [k, before.reduce((a, g) => a + (g.stats[k] ?? 0), 0) / before.length]))
      out.last[id] = [before.length, ...rounded(average)]
    }
    const line = baseLine(history, model.norms[history[0]!.position], season)
    if (line) out.base[id] = rounded(line)
  }
  for (const g of out.games) {
    if (g.week < week) continue
    for (const team of [g.home, g.away]) {
      for (const position of SKILL) {
        const m = model.matchup(position, team, g.week)
        out.matchups[`${position}-${team}-${g.week}`] = [Math.round(m.yards * 1000) / 1000, Math.round(m.touchdowns * 1000) / 1000]
      }
    }
  }
  return out
}

const people = players.filter((p) => p.positions[0] !== 'DEF')
const generatedAt = new Date().toISOString()
const seasonFile = buildSeason(generatedAt)
const meta: DataMeta = {
  generatedAt,
  sources: [
    { name: 'Sleeper player file', url: 'https://docs.sleeper.com', updatedAt: sleeper.modified, detail: 'Names, teams, injury status, depth chart order' },
    { name: 'nflverse stats', url: 'https://github.com/nflverse/nflverse-data', updatedAt: (stats ?? lastStats).modified, detail: `Game results through week ${Math.max(0, ...Object.values(seasonFile.results).flat().map((r) => r[0]!))} of ${season}` },
    { name: 'nflverse schedule', url: 'https://github.com/nflverse/nflverse-data', updatedAt: schedule.modified, detail: 'Kickoff times and betting lines' },
    { name: 'nflverse contracts', url: 'https://github.com/nflverse/nflverse-data', updatedAt: contracts.modified, detail: 'Contract length and pay, from Over the Cap' },
    { name: 'nflverse rosters', url: 'https://github.com/nflverse/nflverse-data', updatedAt: roster.modified, detail: 'Player ID matching' },
    { name: 'nflverse players', url: 'https://github.com/nflverse/nflverse-data', updatedAt: nflPlayers.modified, detail: 'Player ID matching' },
    { name: 'DynastyProcess IDs', url: 'https://github.com/dynastyprocess/data', updatedAt: ids.modified, detail: 'Player ID matching. Updated weekly; the source gives no exact time.' },
  ],
  players: { total: people.length, withStatsId: people.filter((p) => p.gsisId).length, conflicts },
}
const file: PlayersFile = { generatedAt, players }

await mkdir(OUT, { recursive: true })
await writeFile(join(OUT, 'players.json'), JSON.stringify(file))
await writeFile(join(OUT, 'season.json'), JSON.stringify(seasonFile))
await writeFile(join(OUT, 'meta.json'), JSON.stringify(meta))
console.log(`${players.length} players, ${meta.players.withStatsId} of ${people.length} matched, ${conflicts.length} conflicts`)
