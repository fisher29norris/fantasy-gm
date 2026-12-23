import Papa from 'papaparse'
import { impliedPoints, isSkill, matchupFor, norms, opponentFactor, PARAMS, SKILL, usualVolume, weigh, type GameLine, type Matchup, type Norms, type Params, type Skill } from '../../src/core/estimate.ts'
import { STAT_KEYS, type StatLine } from '../../src/core/scoring.ts'
import type { Work } from '../../src/core/teammates.ts'

type Row = Record<string, string>
export const parseCsv = (text: string): Row[] => Papa.parse<Row>(text, { header: true, skipEmptyLines: true }).data

/** nflverse and Sleeper differ on one current team code. */
export const teamCode = (t: string) => (t === 'LA' ? 'LAR' : t)

const COLUMNS: Record<(typeof STAT_KEYS)[number], string> = {
  pass_yd: 'passing_yards', pass_td: 'passing_tds', pass_int: 'passing_interceptions', pass_2pt: 'passing_2pt_conversions',
  rush_yd: 'rushing_yards', rush_td: 'rushing_tds', rush_2pt: 'rushing_2pt_conversions',
  rec: 'receptions', rec_yd: 'receiving_yards', rec_td: 'receiving_tds', rec_2pt: 'receiving_2pt_conversions',
  fum: 'fumbles_total', fum_lost: 'fumbles_lost_total', st_td: 'special_teams_tds',
}

export interface PlayerGame extends GameLine { id: string; name: string; position: Skill }

/** `positions` (by nflverse ID) wins over the file's own, so a two-way player listed as a cornerback still counts. */
export function parseStats(text: string, positions?: ReadonlyMap<string, string>): PlayerGame[] {
  const rows = parseCsv(text)
  for (const c of [...Object.values(COLUMNS), 'attempts', 'carries', 'targets', 'season_type']) {
    if (rows[0] && !(c in rows[0])) throw new Error(`The stats file no longer has a "${c}" column.`)
  }
  return rows.flatMap((r) => {
    const listed = positions?.get(r.player_id!) ?? r.position
    const position = listed === 'FB' ? 'RB' : listed
    if (r.season_type !== 'REG' || !isSkill(position)) return []
    const n = (c: string) => Number(r[c]) || 0
    const stats: StatLine = Object.fromEntries(STAT_KEYS.map((k) => [k, n(COLUMNS[k])]))
    return [{
      id: r.player_id!, name: r.player_display_name!, position, season: n('season'), week: n('week'),
      team: teamCode(r.team!), opponent: teamCode(r.opponent_team!), attempts: n('attempts'), carries: n('carries'), targets: n('targets'), stats,
    }]
  })
}

export interface Game { season: number; week: number; home: string; away: string; kickoff: string; spread: number | null; total: number | null }

/** Kickoffs are listed in US Eastern time. */
function easternToIso(day: string, time: string): string {
  const guess = new Date(`${day}T${time}:00Z`)
  const shown = new Date(guess.toLocaleString('en-US', { timeZone: 'America/New_York' }) + ' UTC')
  return new Date(guess.getTime() + (guess.getTime() - shown.getTime())).toISOString()
}

export function parseGames(text: string, seasons: number[]): Game[] {
  return parseCsv(text).filter((r) => r.game_type === 'REG' && seasons.includes(Number(r.season))).map((r) => ({
    season: Number(r.season), week: Number(r.week), home: teamCode(r.home_team!), away: teamCode(r.away_team!),
    kickoff: easternToIso(r.gameday!, r.gametime || '13:00'),
    spread: r.spread_line ? Number(r.spread_line) : null, total: r.total_line ? Number(r.total_line) : null,
  }))
}

const ppr = (s: StatLine) => s.pass_yd! * 0.04 + s.pass_td! * 4 - s.pass_int! + (s.rush_yd! + s.rec_yd!) * 0.1 + (s.rush_td! + s.rec_td!) * 6 + s.rec!

export interface Model {
  norms: Record<Skill, Norms>
  history: Map<string, PlayerGame[]>
  matchup(position: Skill, team: string, week: number): Matchup
}

/** Everything the estimate may know before `week` kicks off. Later games are dropped first, so backtests can't peek. */
export function buildModel(all: PlayerGame[], games: Game[], season: number, week: number, p: Params = PARAMS): Model {
  const known = all.filter((g) => g.season === season - 1 || (g.season === season && g.week < week))
  const history = Map.groupBy(known, (g) => g.id)
  const byPosition = Object.fromEntries(SKILL.map((s) => [s, norms(known.filter((g) => g.position === s))])) as Record<Skill, Norms>

  // Points each defense allowed to each position, this season only.
  const allowed = new Map<string, Map<number, number>>()
  for (const g of known) {
    if (g.season !== season) continue
    const key = `${g.position}-${g.opponent}`
    const weeks = allowed.get(key) ?? new Map<number, number>()
    weeks.set(g.week, (weeks.get(g.week) ?? 0) + ppr(g.stats))
    allowed.set(key, weeks)
  }
  const average = Object.fromEntries(SKILL.map((s) => {
    const values = [...allowed].filter(([k]) => k.startsWith(`${s}-`)).flatMap(([, v]) => [...v.values()])
    return [s, values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0]
  })) as Record<Skill, number>

  const schedule = games.filter((g) => g.season === season)
  const implied = (team: string, g: Game) =>
    g.total === null || g.spread === null ? null : impliedPoints(g.total, g.spread, g.home === team)
  const usual = new Map<string, number>()
  for (const team of new Set(schedule.flatMap((g) => [g.home, g.away]))) {
    const past = schedule.filter((g) => g.week < week && (g.home === team || g.away === team)).map((g) => implied(team, g)).filter((x) => x !== null)
    if (past.length) usual.set(team, past.reduce((a, b) => a + b, 0) / past.length)
  }

  return {
    norms: byPosition,
    history,
    matchup(position, team, w) {
      const g = schedule.find((x) => x.week === w && (x.home === team || x.away === team))
      if (!g) return { yards: 1, touchdowns: 1 }
      const opponent = g.home === team ? g.away : g.home
      const points = implied(team, g)
      const base = usual.get(team)
      return matchupFor(
        opponentFactor([...(allowed.get(`${position}-${opponent}`)?.values() ?? [])], average[position], p.opponentPrior),
        points !== null && base ? points / base : null, p,
      )
    },
  }
}

/**
 * Each player's usual work, and what teammates usually did in his past games with his current team.
 * `teams` maps nflverse IDs to current teams, null for none. Players missing from it are left out entirely:
 * their availability is unknown, and treating them as gone would hand their work to someone else.
 */
export function buildWork(model: Model, season: number, teams: ReadonlyMap<string, string | null>): Map<string, Work> {
  const known = [...model.history].filter(([id]) => teams.has(id)).map(([id, history]) => {
    const recent = weigh(history, season)
    const n = model.norms[history[0]!.position]
    return { id, position: history[0]!.position, recent, usual: usualVolume(recent, n, 0), base: usualVolume(recent, n, PARAMS.priorGames) }
  })
  const played = new Map<string, typeof known>()
  for (const p of known) for (const { g } of p.recent) {
    if (g.season !== season) continue
    const key = `${g.team}-${g.week}`
    const list = played.get(key)
    if (list) list.push(p); else played.set(key, [p])
  }
  return new Map(known.map((p) => {
    const here = p.recent.filter(({ g }) => g.season === season && g.team === teams.get(p.id))
    const total = here.reduce((a, x) => a + x.w, 0)
    const then = { carries: 0, same: 0, cross: 0 }
    for (const { g, w } of here) for (const o of played.get(`${g.team}-${g.week}`)!) {
      if (o === p) continue
      const share = w / total
      if (o.position === p.position) { then.carries += share * o.usual.carries; then.same += share * o.usual.targets } else then.cross += share * o.usual.targets
    }
    return [p.id, { carries: p.usual.carries, targets: p.usual.targets, baseCarries: p.base.carries, baseTargets: p.base.targets, then: total > 0 ? then : null }]
  }))
}
