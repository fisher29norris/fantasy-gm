import { isSkill } from './estimate.ts'
import { rosteredIds, usablePositions, type PlayerIndex } from './players.ts'
import { consistency, Projector, type Consistency, type OutsideProjections, type Projection, type SeasonData } from './project.ts'
import type { Format, League, Player, Stance } from './types.ts'
import { blendSeasons, futureYears, longTermValue, type CurveKey } from './value/dynasty.ts'
import { restOfSeasonValue } from './value/redraft.ts'
import { replacementLevels } from './value/replacement.ts'

export interface Market {
  /** Combined trade value by player ID or pick key. */
  values: Record<string, number>
  trend: Record<string, number>
  /** Second source on the same scale, where it applies. */
  second: Record<string, number> | null
}

export interface PlayerNumbers {
  player: Player
  week: Projection
  /** This week through the final fantasy playoff week. */
  rest: Projection[]
  results: { week: number; points: number }[]
  consistency: Consistency | null
  /** Points in a normal healthy week: rest-of-season projection in redraft, two-season average in dynasty. */
  typical: number
  /** Points above replacement for the rest of this season. */
  now: number
  /** Dynasty and keeper only: expected points above replacement in each of the next four seasons. */
  years: number[] | null
  /** Dynasty and keeper only: `years` combined, discounted by stance. */
  longTerm: number | null
  market: number | null
  trend: number | null
  /** The app's value on the market's scale, so the two can be compared. Null when the market doesn't list the player. */
  appIndex: number | null
  appRank: number | null
  marketRank: number | null
}

export interface LeagueNumbers {
  week: number
  finalWeek: number
  /** False once no fantasy weeks remain. */
  inSeason: boolean
  players: Map<string, PlayerNumbers>
  replacement: Record<string, number>
  /** Replacement level for `typical` points. */
  typicalReplacement: Record<string, number>
  projector: Projector
}

/** A rebuilding team gets little from points scored this season. */
const NOW_WEIGHT: Record<Stance | 'neutral', number> = { 'win-now': 1, contending: 1, neutral: 0.7, rebuilding: 0.25 }

export interface NumbersInput {
  league: League
  format: Format
  stance: Stance | undefined
  players: PlayerIndex
  season: SeasonData
  outside: OutsideProjections
  market: Market | null
}

export function leagueNumbers(input: NumbersInput): LeagueNumbers {
  const { league, format, stance, season, outside, market } = input
  const { settings } = league
  const week = league.week
  const finalWeek = settings.playoffWeeks?.at(-1) ?? 17
  const inSeason = league.phase !== 'offseason' && week <= finalWeek
  const weeks = inSeason ? Array.from({ length: finalWeek - week + 1 }, (_, i) => week + i) : []
  const projector = new Projector(season, outside, settings.scoring, week, input.players.values())
  const usable = usablePositions(league)
  const rostered = rosteredIds(league)
  const pool = [...input.players.values()].filter((p) => rostered.has(p.id) || (p.team && p.positions.some((x) => usable.has(x))))

  const rows = pool.map((player) => {
    const rest = weeks.map((w) => projector.project(player, w))
    const results = projector.results(player)
    const playing = rest.filter((r) => r.status === 'playing')
    return { player, rest, results, consistency: consistency(results), perWeek: playing.length ? playing.reduce((a, r) => a + r.points, 0) / playing.length : 0 }
  })
  const replacement = replacementLevels(settings, rows.map((r) => ({ positions: r.player.positions, points: r.perWeek })))

  // Long-term value compares season averages with season averages, the same way the curves were built.
  const longRun = format === 'redraft' ? null : rows.map((r) => {
    const now = r.results.length ? { games: r.results.length, perGame: r.results.reduce((a, x) => a + x.points, 0) / r.results.length } : null
    return { positions: r.player.positions, points: blendSeasons(now, projector.lastSeason(r.player)) ?? 0 }
  })
  const longReplacement = longRun && replacementLevels(settings, longRun)

  const players = new Map<string, PlayerNumbers>()
  rows.forEach((r, i) => {
    const position = r.player.positions[0] ?? ''
    const now = restOfSeasonValue(r.rest, replacement[position] ?? 0, settings.playoffWeeks ?? [])
    const years = longRun && isSkill(position)
      ? futureYears({
          perGameOverReplacement: longRun[i]!.points - (longReplacement![position] ?? 0),
          gamesPlayed: r.results.length, age: ageAfterSeason(r.player, league.season), seasons: (r.player.yearsExp ?? 0) + 1, draftPick: r.player.draftPick,
        }, (position === 'QB' && settings.superflex ? 'QB_SF' : position) as CurveKey)
      : null
    players.set(r.player.id, {
      player: r.player, rest: r.rest, results: r.results, consistency: r.consistency, now,
      typical: longRun ? longRun[i]!.points || r.perWeek : r.perWeek,
      week: r.rest[0] ?? projector.project(r.player, week),
      years, longTerm: years && longTermValue(years, stance),
      market: market?.values[r.player.id] ?? null, trend: market?.trend[r.player.id] ?? null,
      appIndex: null, appRank: null, marketRank: null,
    })
  })
  rankAgainstMarket([...players.values()], stance)
  return { week, finalWeek, inSeason, players, replacement, typicalReplacement: longReplacement ?? replacement, projector }
}

/** Without a birth date, assume a typical age for the player's experience. */
function ageAfterSeason(p: Player, season: number): number {
  if (p.birthDate) return season + 1 - (1970 + Date.parse(p.birthDate) / 31_557_600_000)
  return p.age ?? 23 + (p.yearsExp ?? 0)
}

export const appValue = (n: PlayerNumbers, stance: Stance | undefined) =>
  n.longTerm === null ? n.now : n.now * NOW_WEIGHT[stance ?? 'neutral'] + n.longTerm

/** Gives each player the market value held by whoever has the same rank there. Only listed players take part. */
function rankAgainstMarket(all: PlayerNumbers[], stance: Stance | undefined) {
  const listed = all.filter((n) => n.market !== null)
  const byMarket = [...listed].sort((a, b) => b.market! - a.market!)
  byMarket.forEach((n, i) => { n.marketRank = i + 1 })
  const byApp = [...listed].sort((a, b) => appValue(b, stance) - appValue(a, stance) || b.market! - a.market!)
  byApp.forEach((n, i) => {
    // Players the app sees as replacement level are tied, so a rank would be made up.
    if (appValue(n, stance) <= 0) return
    n.appRank = i + 1
    n.appIndex = byMarket[i]!.market
  })
}

/** Puts a second source on the first one's scale by matching ranks, then averages the two. */
export function combineMarkets(main: { values: Record<string, number>; trend: Record<string, number> }, second: Record<string, number> | null): Market {
  if (!second) return { ...main, second: null }
  const shared = Object.keys(main.values).filter((k) => k in second)
  const scale = shared.map((k) => main.values[k]!).sort((a, b) => b - a)
  const rescaled = Object.fromEntries([...shared].sort((a, b) => second[b]! - second[a]!).map((k, i) => [k, scale[i]!]))
  const values = Object.fromEntries(Object.entries(main.values).map(([k, v]) => [k, k in rescaled ? Math.round((v + rescaled[k]!) / 2) : v]))
  return { values, trend: main.trend, second: rescaled }
}
