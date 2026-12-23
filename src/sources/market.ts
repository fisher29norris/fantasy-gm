import type { LeagueSettings } from '../core/types.ts'

/** Trade values from real trades. Player keys are Sleeper IDs; pick keys look like "2027-1" or "2027-1-early". */
export interface MarketValues {
  values: Record<string, number>
  /** Change over the past 30 days, where the source gives it. */
  trend: Record<string, number>
}

const json = async <T>(url: string, name: string): Promise<T> => {
  const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`${name} returned ${res.status}`)
  return (await res.json()) as T
}

interface FcRow { player: { name: string; position: string; sleeperId: string | null }; value: number; trend30Day: number }

/** "2027 1st (Early)" becomes "2027-1-early". */
export function pickKey(name: string): string | null {
  const m = /^(\d{4}) (?:Round )?(\d)(?:st|nd|rd|th)?(?: \(?(Early|Mid|Late)\)?)?$/.exec(name)
  return m ? `${m[1]}-${m[2]}${m[3] ? `-${m[3].toLowerCase()}` : ''}` : null
}

export function parseFantasyCalc(rows: FcRow[]): MarketValues {
  const out: MarketValues = { values: {}, trend: {} }
  for (const r of rows) {
    const key = r.player.position === 'PICK' ? pickKey(r.player.name) : r.player.sleeperId
    if (!key) continue
    out.values[key] = r.value
    out.trend[key] = r.trend30Day
  }
  return out
}

export interface FcFormat { dynasty: boolean; superflex: boolean; teams: number; ppr: number; tep: 'none' | 'te+' | 'te++' }
/** A format FantasyCalc publishes, with its share of the blended value. Shares add up to 1. */
export interface FcPart { format: FcFormat; share: number }

/** FantasyCalc covers set formats only, so in-between scoring is a weighted mix of the two nearest. */
export function fantasyCalcParts(s: LeagueSettings, dynasty: boolean): { parts: FcPart[]; adjusted: string | null } {
  const rule = (k: string) => s.scoring.find((r) => r.key === k)?.points ?? 0
  const near = <T,>(points: number, steps: [number, T][]): [T, number][] => {
    const x = Math.min(steps.at(-1)![0], Math.max(steps[0]![0], points))
    const hi = steps.findIndex(([v]) => v >= x)
    if (steps[hi]![0] === x) return [[steps[hi]![1], 1]]
    const [a, b] = [steps[hi - 1]!, steps[hi]!]
    const share = (x - a[0]) / (b[0] - a[0])
    return [[a[1], 1 - share], [b[1], share]]
  }
  const teams = [8, 10, 12, 14].reduce((best, n) => (Math.abs(n - s.teamCount) < Math.abs(best - s.teamCount) ? n : best))
  const ppr = near(rule('rec'), [[0, 0], [0.5, 0.5], [1, 1]])
  // Assumes te+ means about half a point extra per tight end catch and te++ a full point.
  const tep = near(rule('bonus_rec_te'), [[0, 'none' as const], [0.5, 'te+' as const], [1, 'te++' as const]])
  const parts = ppr.flatMap(([p, a]) => tep.map(([t, b]): FcPart => ({ format: { dynasty, superflex: s.superflex, teams, ppr: p, tep: t }, share: a * b })))
  const notes = [
    parts.length > 1 ? 'mixes the nearest scoring formats' : null,
    teams !== s.teamCount ? `uses ${teams}-team values` : null,
  ].filter(Boolean)
  return { parts, adjusted: notes.length ? notes.join(' and ') : null }
}

export const formatKey = (f: FcFormat) => `${f.dynasty ? 'dyn' : 'red'}-${f.superflex ? 2 : 1}-${f.teams}-${f.ppr}-${f.tep}`

export async function fetchFantasyCalc(f: FcFormat): Promise<MarketValues> {
  const q = new URLSearchParams({ isDynasty: String(f.dynasty), numQbs: f.superflex ? '2' : '1', numTeams: String(f.teams), ppr: String(f.ppr) })
  if (f.tep !== 'none') q.set('tep', f.tep)
  return parseFantasyCalc(await json<FcRow[]>(`https://api.fantasycalc.com/values/current?${q}`, 'FantasyCalc'))
}

export function mix(parts: { values: MarketValues; share: number }[]): MarketValues {
  const out: MarketValues = { values: {}, trend: {} }
  for (const field of ['values', 'trend'] as const) {
    for (const key of new Set(parts.flatMap((p) => Object.keys(p.values[field])))) {
      out[field][key] = Math.round(parts.reduce((a, p) => a + p.share * (p.values[field][key] ?? 0), 0))
    }
  }
  return out
}

interface DdFile { players: { sleeper_id: string; position: string; base_value: number }[] }

export function parseDynastyDealer(file: DdFile): MarketValues {
  const out: MarketValues = { values: {}, trend: {} }
  for (const p of file.players) {
    const pick = /^pick_(\d{4})_(\d)_(early|mid|late)$/.exec(p.sleeper_id)
    if (p.position === 'PICK' && !pick) continue
    out.values[pick ? `${pick[1]}-${pick[2]}-${pick[3]}` : p.sleeper_id] = p.base_value
  }
  return out
}

/** Its dynasty values track superflex trades and don't change with league format, so the app uses them only there. */
export const fetchDynastyDealer = async () =>
  parseDynastyDealer(await json<DdFile>('https://www.dynastydealer.com/api/player-values', 'Dynasty Dealer'))
