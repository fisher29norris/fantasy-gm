import { useEffect, useMemo, useState } from 'react'
import { planLineup, type LineupPlan } from '../core/advice.ts'
import { combineMarkets, leagueNumbers, type LeagueNumbers, type Market } from '../core/numbers.ts'
import { buildTradeContext, type TradeContext } from '../core/trade/context.ts'
import { valueRanks, type ValueRanks } from '../core/ranks.ts'
import type { Format, Stance, Team } from '../core/types.ts'
import { fantasyCalcParts, formatKey, mix } from '../sources/market.ts'
import type { AppState } from './useApp.ts'

export interface NumbersState {
  league: LeagueNumbers | null
  plan: LineupPlan | null
  me: Team | null
  format: Format | null
  stance: Stance | undefined
  market: Market | null
  ranks: ValueRanks | null
  /** Everything trade advice needs. Null until values and projections load. */
  trade: TradeContext | null
  /** How FantasyCalc's formats were adapted to this league, if they were. */
  marketNote: string | null
  marketSavedAt: number | null
  marketError: string | null
  projections: { savedAt: number | null; updatedAt: number | null; error: string | null; loading: boolean }
}

export function useNumbers(app: AppState): NumbersState {
  const league = app.league.data
  const format = league && app.formatOf(league)
  const stance = league ? app.prefs.leagues[league.id]?.stance : undefined
  const season = app.nfl.data?.season ?? null

  // Kickoffs lock players, so the plan has to notice time passing.
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const market = useMemo(() => {
    if (!league || !format) return null
    const { parts, adjusted } = fantasyCalcParts(league.settings, format !== 'redraft')
    const states = parts.map((p) => app.fantasyCalc[formatKey(p.format)])
    const error = states.find((s) => s?.error)?.error ?? null
    // A blend missing one part would be skewed, so it waits for all of them.
    if (!states.every((s) => s?.data)) return { data: null, adjusted, savedAt: null, error }
    const main = mix(parts.map((p, i) => ({ values: states[i]!.data!, share: p.share })))
    const second = format !== 'redraft' && league.settings.superflex ? (app.dynastyDealer.data?.values ?? null) : null
    return { data: combineMarkets(main, second), adjusted, savedAt: Math.min(...states.map((s) => s!.savedAt ?? 0)), error }
  }, [league, format, app.fantasyCalc, app.dynastyDealer])

  const week = league ? app.projections[league.week] : undefined
  const numbers = useMemo(() => {
    if (!league || !format || !season || app.players.size === 0) return null
    // Wait for this week's projections, or for them to fail, so the lineup doesn't flicker between answers.
    if (league.phase !== 'offseason' && league.week <= 18 && (!week || (week.loading && !week.data))) return null
    const outside = new Map(Object.values(app.projections).flatMap((s) => (s.data ? [[s.data.week, s.data.players] as const] : [])))
    return leagueNumbers({ league, format, stance, players: app.players, season, outside, market: market?.data ?? null })
  }, [league, format, stance, season, app.players, app.projections, market?.data, week])

  const ranks = useMemo(() => (numbers ? valueRanks(numbers.players.values()) : null), [numbers])
  const counts = league ? app.tradeCounts[league.id] : undefined
  const trade = useMemo(() => {
    if (!league || !format || !numbers || !market?.data) return null
    return buildTradeContext({ league, numbers, market: market.data, format, stance, tradeCounts: counts?.data ?? null })
  }, [league, format, stance, numbers, market?.data, counts?.data])

  const me = league?.teams.find((t) => t.rosterId === league.myRosterId) ?? null
  const plan = useMemo(() => (league && numbers && me ? planLineup(league, numbers, me, now) : null), [league, numbers, me, now])
  return {
    league: numbers, plan, me, format, stance,
    market: market?.data ?? null, ranks, trade, marketNote: market?.adjusted ?? null, marketSavedAt: market?.savedAt ?? null, marketError: market?.error ?? null,
    projections: { savedAt: week?.savedAt ?? null, updatedAt: week?.data?.updatedAt ?? null, error: week?.error ?? null, loading: week?.loading ?? true },
  }
}
