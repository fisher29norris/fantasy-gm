import type { ReactNode } from 'react'
import { startLabel, statusText } from '../core/advice.ts'
import { priceOpinion } from '../core/ranks.ts'
import { tagAssets } from '../core/trade/tags.ts'
import { OWN_SHARE } from '../core/project.ts'
import { ago, OPINION, pts, teamLabel } from './format.ts'
import { Help, Injury, Sheet, TagChip } from './parts.tsx'
import type { AppState } from './useApp.ts'
import type { NumbersState } from './useNumbers.ts'

const whole = (n: number) => Math.round(n).toLocaleString('en-US')

export function PlayerSheet({ id, app, numbers, onClose }: { id: string; app: AppState; numbers: NumbersState; onClose: () => void }) {
  const player = app.players.get(id)
  const league = app.league.data
  const n = numbers.league?.players.get(id)
  if (!player) return null
  const owner = league?.teams.find((t) => t.players.includes(id))
  const { contract } = player
  const recent = n?.results.slice(-5) ?? []
  const best = Math.max(1, ...recent.map((r) => r.points))
  const label = n && startLabel(n)
  const opinion = n && priceOpinion(n)
  const mine = owner?.rosterId === league?.myRosterId
  const tagged = mine && numbers.trade ? tagAssets(numbers.trade).find((t) => t.asset.key === id) : undefined
  const place = numbers.ranks?.position.get(id)
  const seasons = [n?.now ?? 0, ...(n?.years ?? [])]
  const topSeason = Math.max(1, ...seasons)
  return (
    <Sheet label={player.name} onClose={onClose} header={<>
      <h2 className="text-xl font-bold">{player.name}</h2>
      <p className="text-dim">{[player.positions.join('/'), player.team ?? 'No team', player.age && player.positions[0] !== 'DEF' ? `age ${player.age}` : null].filter(Boolean).join(' · ')}</p>
      <p className="text-sm text-dim">{owner ? `On ${mine ? 'your team' : teamLabel(owner)}` : 'Free agent'}{league && ` in ${league.name}`}</p>
      <Injury player={player} />
    </>}>
        {n && (
          <div className="grid gap-3 rounded-2xl bg-raised p-3">
            <dl className="grid grid-cols-2 gap-3">
              {numbers.league?.inSeason && <Big label={`Week ${n.week.week} projection`} value={n.week.status === 'playing' ? `${pts(n.week.points)} points` : 'Not playing'} />}
              <Big label="Trade value rank" value={place ? `${player.positions[0]}${place}` : 'Not listed'} />
            </dl>
            {tagged && <p className="text-[0.9375rem]"><TagChip tag={tagged.tag} /> {tagged.why[0]?.text}</p>}
            <div className="flex"><Help terms={['projection', 'startType', 'tradeValue', 'positionRank', 'appView', 'extraPoints', 'tags']} /></div>
          </div>
        )}
        {!n && <p className="text-dim">Numbers aren't available for this player.</p>}
        {n && numbers.league?.inSeason && (
          <Section title={`Week ${n.week.week}`} aside={n.week.opponent ? `${n.week.home ? 'vs' : 'at'} ${n.week.opponent}` : undefined}>
            {n.week.status !== 'playing' && <p>{statusText(n)}</p>}
            {(n.week.outside !== null || n.week.own !== null) && <Rows rows={[
              [n.week.status === 'playing' ? 'Projected points' : 'If active', pts(n.week.status === 'playing' ? n.week.points : combined(n.week.outside, n.week.own))],
              ["Sleeper's forecast", n.week.outside === null ? 'None' : pts(n.week.outside)],
              ["App's forecast", n.week.own === null ? 'None' : pts(n.week.own)],
              ...(Math.abs(n.week.teammates) >= 0.1 ? [["Included for teammates out or back", `${n.week.teammates > 0 ? '+' : ''}${pts(n.week.teammates)}`] as [string, string]] : []),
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
                  <Bar share={r.points / best} />
                  <b className="text-right">{pts(r.points)}</b>
                </li>
              ))}
            </ul>
            {n?.consistency && <p className="mt-2 text-sm text-dim">{n.consistency.games} games this season, averaging {pts(n.consistency.mean)}. Most land between {pts(n.consistency.low)} and {pts(n.consistency.high)}.</p>}
          </Section>
        )}
        {n && (
          <Section title="What others pay" aside={numbers.marketSavedAt ? ago(numbers.marketSavedAt) : undefined}>
            {n.market === null ? <p className="text-dim">No trade value is listed for this player.</p> : (
              <>
                <p className="mb-1 flex items-baseline justify-between"><b className="text-lg tabular-nums">{whole(n.market)}</b><span className="text-sm text-dim">Highest player: {whole(numbers.ranks?.top ?? n.market)}</span></p>
                <Bar share={n.market / (numbers.ranks?.top || n.market)} />
                <div className="mt-2"><Rows rows={[
                  ['Rank among all players', n.marketRank ? `${n.marketRank}` : 'Unranked'],
                  ...(n.trend !== null ? [['Change in 30 days', `${n.trend > 0 ? '+' : ''}${whole(n.trend)}`] as [string, string]] : []),
                  ["App's view", opinion ? OPINION[opinion] : 'Not compared'],
                  ...(n.appIndex !== null ? [["App's own value", whole(n.appIndex)] as [string, string]] : []),
                ]} /></div>
                <p className="mt-2 text-sm text-dim">From real trades: <a className="font-semibold text-accent" href="https://fantasycalc.com">FantasyCalc.com</a>{numbers.market?.second && <> and <a className="font-semibold text-accent" href="https://www.dynastydealer.com">Dynasty Dealer</a></>}.</p>
              </>
            )}
          </Section>
        )}
        {n && (
          <Section title="Extra points over a backup" aside="Projection">
            {n.years ? (
              <ul className="grid gap-1.5">
                {seasons.map((v, i) => (
                  <li key={i} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2 text-sm tabular-nums">
                    <span className="text-dim">{i === 0 ? 'Rest of year' : (league?.season ?? 0) + i}</span><Bar share={v / topSeason} /><b className="text-right">{whole(v)}</b>
                  </li>
                ))}
              </ul>
            ) : <p><b>{whole(n.now)}</b> through week {numbers.league?.finalWeek}.</p>}
            <p className="mt-2 text-sm text-dim">How much more this player should score than an easy-to-get backup at the position.{n.years && ' Later seasons cover the full year, so expect them to be larger than what is left of this one.'}</p>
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
    </Sheet>
  )
}

const combined = (outside: number | null, own: number | null) => (outside !== null && own !== null ? outside * (1 - OWN_SHARE) + own * OWN_SHARE : (outside ?? own ?? 0))

const Section = ({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) => (
  <section><div className="mb-1.5 flex items-baseline justify-between"><h3 className="font-semibold">{title}</h3>{aside && <span className="text-sm text-dim">{aside}</span>}</div>{children}</section>
)

const Rows = ({ rows }: { rows: [string, string][] }) => (
  <dl>{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-line py-1.5 last:border-0"><dt className="text-dim">{k}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>)}</dl>
)

const Big = ({ label, value }: { label: string; value: string }) => <div><dt className="text-sm text-dim">{label}</dt><dd className="text-xl font-bold">{value}</dd></div>
const Bar = ({ share }: { share: number }) => <span className="block h-2.5 rounded-full bg-raised"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(2, share * 100))}%` }} /></span>
