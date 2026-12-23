import { startLabel, statusText } from '../../core/advice.ts'
import type { League } from '../../core/types.ts'
import { ago, pts } from '../format.ts'
import { Amount, Card, ClaimLine, Heading, Fold, Notice, PlayerRow, RecommendationCard } from '../parts.tsx'
import type { NumbersState } from '../useNumbers.ts'

const percent = (n: number) => (n > 0.99 ? 'over 99%' : n < 0.01 ? 'under 1%' : `${Math.round(n * 100)}%`)

/** The top move for the lineup, or a plain statement that nothing should change. */
export function LineupMove({ league, numbers }: { league: League; numbers: NumbersState }) {
  const { plan } = numbers
  if (!plan) return null
  if (plan.recommendation) return <RecommendationCard title={`Week ${league.week} advice`} rec={plan.recommendation} />
  if (plan.slots.every((s) => s.locked)) return null
  return (
    <Card title="Leave your lineup alone">
      <p>{plan.slots.some((s) => s.id === null) ? 'No one on your bench can fill the open slot. Check free agents.' : 'No swap on your roster projects to add a full point this week.'}</p>
    </Card>
  )
}

export function Lineup({ league, numbers }: { league: League; numbers: NumbersState }) {
  const { plan, league: all, projections } = numbers
  if (!all) return projections.error ? null : <Card><p className="text-dim">Loading projections.</p></Card>
  if (!plan) {
    return (
      <Card title="No lineup to set">
        <p className="text-dim">{league.phase === 'offseason' ? 'Lineups return when the season starts.' : `Sleeper lists no matchup for you in week ${league.week}.`}</p>
      </Card>
    )
  }
  const { forecast } = plan
  return (
    <>
      <Heading title={`Week ${league.week} lineup`} help={['projection', 'winChance', 'startType', 'lowHigh', 'confidence']}>
        The best lineup you can start, with the points each player should score.
      </Heading>
      {projections.error && <Notice>Sleeper projections couldn't refresh. {projections.error} {projections.savedAt ? `Using the copy saved ${ago(projections.savedAt)}.` : "These numbers use only the app's own estimate, which doesn't know about late injury news."}</Notice>}
      <LineupMove league={league} numbers={numbers} />
      {plan.activate.map(({ player, gain }) => (
        <Card key={player.player.id} title={`${player.player.name} is stuck in an IR slot`}>
          <p>Starting {player.player.name} would add about {pts(gain)} points.{player.player.injury ? ` The current status is ${player.player.injury.toLowerCase()}, so check the news first.` : ''} {plan.stashable[0] ? `To open a bench spot, move ${plan.stashable[0].player.name} to the IR slot.` : 'You need an open bench spot to make the move.'}</p>
        </Card>
      ))}
      {forecast && (
        <Card title="Projected score" aside="Estimate">
          <div className="flex items-end justify-between tabular-nums">
            <div><div className="text-sm text-dim">You</div><div className="text-3xl font-bold">{pts(forecast.mine)}</div></div>
            <div className="text-center"><div className="text-sm text-dim">Win chance</div><div className="text-xl font-semibold">{percent(forecast.winChance)}</div></div>
            <div className="text-right"><div className="text-sm text-dim">Opponent</div><div className="text-3xl font-bold">{pts(forecast.theirs)}</div></div>
          </div>
        </Card>
      )}
      <Card title="Recommended lineup" aside={`${pts(plan.points)} points`}>
        <ul>
          {plan.slots.map((s, i) => {
            const n = s.id ? all.players.get(s.id) : undefined
            const label = n && startLabel(n)
            return (
              <PlayerRow key={i} id={s.id} player={n?.player} slot={s.label} tag={[s.locked ? 'Locked' : null, label].filter(Boolean).join(' · ') || undefined}
                right={n && <><Amount value={pts(n.week.points)} unit="points" />{plan.start.includes(n) && <div className="font-semibold text-accent">Move in</div>}</>} />
            )
          })}
        </ul>
        {plan.sit.length > 0 && <div className="mt-3"><h3 className="text-sm font-semibold text-dim">Move out</h3>
          <ul>{plan.sit.map((n) => <PlayerRow key={n.player.id} id={n.player.id} player={n.player} tag={n.week.status === 'playing' ? undefined : statusText(n)} right={<Amount value={pts(n.week.points)} unit="points" />} />)}</ul></div>}
      </Card>
      {plan.closeCalls.length > 0 && <h2 className="mt-2 text-lg font-semibold">Close calls</h2>}
      {plan.closeCalls.map((c) => (
        <Card key={c.bench.player.id} title={c.slot} aside={`${pts(Math.abs(c.gap))} apart`}>
          <div className="grid grid-cols-[1fr_auto_1fr] gap-x-3 gap-y-1 text-center tabular-nums">
            <b className="leading-tight">{c.starter.player.name}</b><span /><b className="leading-tight">{c.bench.player.name}</b>
            <Compare label="Projected" a={c.starter.week.points} b={c.bench.week.points} />
            <Compare label="Low game" a={c.starter.consistency?.low} b={c.bench.consistency?.low} />
            <Compare label="High game" a={c.starter.consistency?.high} b={c.bench.consistency?.high} />
          </div>
          <ul className="mt-3"><ClaimLine claim={c.note} /></ul>
        </Card>
      ))}
      <Fold title="How this works">
        <div className="grid gap-2 text-sm">
          <p>Projections combine Sleeper (from RotoWire, 60%) with the app's own estimate (40%), scored with this league's rules. The app's estimate uses recent usage, injured teammates, the opponent and betting lines.</p>
          <p>Low and high games are the 25th and 80th percentile of this season's scores. Risky means an injury status, fewer than four games, or two sources far apart.</p>
          <p>Win chance assumes your opponent keeps their current lineup. Players are locked once their game starts, and doubtful players count as out.</p>
          {projections.updatedAt && <p>Sleeper projections last changed {ago(projections.updatedAt)}.</p>}
        </div>
      </Fold>
    </>
  )
}

const Compare = ({ label, a, b }: { label: string; a: number | undefined; b: number | undefined }) => (
  <><span>{a === undefined ? 'No data' : pts(a)}</span><span className="text-sm text-dim">{label}</span><span>{b === undefined ? 'No data' : pts(b)}</span></>
)
