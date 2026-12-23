import { useEffect, useRef, type ReactNode } from 'react'
import { startLabel, statusText } from '../core/advice.ts'
import { OWN_SHARE } from '../core/project.ts'
import { ago, FORMAT_LABEL, pts, teamLabel } from './format.ts'
import { Injury } from './parts.tsx'
import type { AppState } from './useApp.ts'
import type { NumbersState } from './useNumbers.ts'

const whole = (n: number) => Math.round(n).toLocaleString('en-US')

export function PlayerSheet({ id, app, numbers, onClose }: { id: string; app: AppState; numbers: NumbersState; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const player = app.players.get(id)
  const league = app.league.data
  const n = numbers.league?.players.get(id)
  if (!player) return null
  const owner = league?.teams.find((t) => t.players.includes(id))
  const { contract } = player
  const recent = n?.results.slice(-5) ?? []
  const best = Math.max(1, ...recent.map((r) => r.points))
  const label = n && startLabel(n)
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close() }} aria-label={player.name}
      className="fixed inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-line bg-card text-ink backdrop:bg-black/50">
      <div className="grid gap-4 p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold">{player.name}</h2>
            <p className="text-dim">{[player.positions.join('/'), player.team ?? 'No team', player.age && player.positions[0] !== 'DEF' ? `age ${player.age}` : null].filter(Boolean).join(' · ')}</p>
            <p className="text-sm text-dim">{owner ? `On ${owner.rosterId === league?.myRosterId ? 'your team' : teamLabel(owner)}` : 'Free agent'}{league && ` in ${league.name}`}</p>
            <Injury player={player} />
          </div>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-raised">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </div>
        {!n && <p className="text-dim">Numbers aren't available for this player.</p>}
        {n && numbers.league?.inSeason && (
          <Section title={`Week ${n.week.week}`} aside={n.week.opponent ? `${n.week.home ? 'vs' : 'at'} ${n.week.opponent}` : undefined}>
            {n.week.status !== 'playing' && <p>{statusText(n)}</p>}
            {(n.week.outside !== null || n.week.own !== null) && <Rows rows={[
              [n.week.status === 'playing' ? 'Combined projection' : 'If active, combined', pts(n.week.status === 'playing' ? n.week.points : combined(n.week.outside, n.week.own))],
              ['Sleeper (RotoWire)', n.week.outside === null ? 'None' : pts(n.week.outside)],
              ["App's own estimate", n.week.own === null ? 'None' : pts(n.week.own)],
              ...(n.week.spread !== null ? [['Gap between them', pts(n.week.spread)] as [string, string]] : []),
              ...(Math.abs(n.week.teammates) >= 0.1 ? [["App's change for teammates out or back", `${n.week.teammates > 0 ? '+' : ''}${pts(n.week.teammates)}`] as [string, string]] : []),
              ...(label ? [['Type of start', label] as [string, string]] : []),
            ]} />}
          </Section>
        )}
        {recent.length > 0 && (
          <Section title="Recent games" aside="Your league's scoring">
            <ul className="grid gap-1.5">
              {recent.map((r) => (
                <li key={r.week} className="grid grid-cols-[4rem_1fr_3rem] items-center gap-2 text-sm tabular-nums">
                  <span className="text-dim">Week {r.week}</span>
                  <span className="h-2.5 rounded-full bg-raised"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (r.points / best) * 100)}%` }} /></span>
                  <b className="text-right">{pts(r.points)}</b>
                </li>
              ))}
            </ul>
            {n?.consistency && <p className="mt-2 text-sm text-dim">{n.consistency.games} games this season, averaging {pts(n.consistency.mean)}. Most land between {pts(n.consistency.low)} and {pts(n.consistency.high)}.</p>}
          </Section>
        )}
        {n && (
          <Section title="Value" aside={numbers.format ? FORMAT_LABEL[numbers.format] : undefined}>
            <Rows rows={[
              ['Market trade value', n.market === null ? 'Not listed' : `${whole(n.market)} (${n.marketRank ? `rank ${n.marketRank}` : 'unranked'})`],
              ['App on the same scale', n.appIndex === null ? (n.market === null ? 'Not compared' : 'Replacement level') : `${whole(n.appIndex)} (rank ${n.appRank})`],
              ...(n.trend !== null ? [['Market, past 30 days', `${n.trend > 0 ? '+' : ''}${whole(n.trend)}`] as [string, string]] : []),
              ['Points over replacement, this season', whole(n.now)],
              ...(n.years ? n.years.map((v, i): [string, string] => [`Expected in ${(league?.season ?? 0) + i + 1}`, whole(v)]) : []),
            ]} />
            {numbers.marketSavedAt && <p className="mt-2 text-sm text-dim">Market: <a className="font-semibold text-accent" href="https://fantasycalc.com">FantasyCalc.com</a>{numbers.market?.second && <> and <a className="font-semibold text-accent" href="https://www.dynastydealer.com">Dynasty Dealer</a></>}, {ago(numbers.marketSavedAt)}.</p>}
          </Section>
        )}
        <Section title="Background">
          <Rows rows={[
            ['Contract', contract ? `Signed ${contract.signed}, ${contract.years} ${contract.years === 1 ? 'year' : 'years'}, $${contract.perYear}M a year` : 'No data'],
            ['NFL draft', player.draftPick ? `Pick ${player.draftPick}` : player.gsisId ? 'Undrafted or no data' : 'No data'],
            ['Depth chart', player.depthPosition ? `${player.depthPosition}${player.depthOrder ?? ''}` : 'No data'],
            ...(player.gsisId || player.positions[0] === 'DEF' ? [] : [['Stats link', 'Unmatched, so no game stats'] as [string, string]]),
          ]} />
        </Section>
      </div>
    </dialog>
  )
}

const combined = (outside: number | null, own: number | null) => (outside !== null && own !== null ? outside * (1 - OWN_SHARE) + own * OWN_SHARE : (outside ?? own ?? 0))

const Section = ({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) => (
  <section><div className="mb-1.5 flex items-baseline justify-between"><h3 className="font-semibold">{title}</h3>{aside && <span className="text-sm text-dim">{aside}</span>}</div>{children}</section>
)

const Rows = ({ rows }: { rows: [string, string][] }) => (
  <dl>{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-line py-1.5 last:border-0"><dt className="text-dim">{k}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>)}</dl>
)
