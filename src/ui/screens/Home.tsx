import { futurePicks } from '../../core/picks.ts'
import { lineupIssues } from '../../core/lineup.ts'
import { standings } from '../../core/standings.ts'
import type { League, MatchupSide } from '../../core/types.ts'
import { ago, ordinal, pts, record, STANCE_LABEL, teamLabel, teamOf } from '../format.ts'
import { Card, Fold, PlayerRow } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import type { NumbersState } from '../useNumbers.ts'
import { LineupMove } from './Lineup.tsx'
import { Loading } from './Loading.tsx'

export function Home({ app, numbers }: { app: AppState; numbers: NumbersState }) {
  const league = app.league.data
  if (!league) return <Loading app={app} />
  const me = league.teams.find((t) => t.rosterId === league.myRosterId)
  if (!me) return <Card title="No team here"><p className="text-dim">You're in this league, but Sleeper shows no roster under your username.</p></Card>
  const rows = standings(league.teams)
  const rank = rows.find((r) => r.team === me)?.rank ?? 0
  const injured = me.players.map((id) => app.players.get(id)).filter((p) => p?.injury)
  const format = app.formatOf(league)
  const picks = futurePicks(league, format === 'dynasty')?.get(me.rosterId)
  const stance = app.prefs.leagues[league.id]?.stance
  return (
    <>
      <LineupCheck app={app} league={league} />
      <LineupMove league={league} numbers={numbers} />
      {league.matchup ? <MatchupCard app={app} league={league} numbers={numbers} /> : (
        <Card title={league.phase === 'offseason' ? 'Offseason' : 'Matchup'}>
          <p className="text-dim">
            {league.phase === 'offseason'
              ? `The ${league.season} season is over. ${format === 'dynasty' ? 'Rosters and future picks are below.' : 'This league will update when Sleeper renews it.'}`
              : league.phase === 'preseason' ? 'Matchups appear once the season starts.' : `Sleeper lists no matchup for you in week ${league.week}.`}
          </p>
        </Card>
      )}
      <Card title={`${ordinal(rank)} of ${league.teams.length}`} aside={<a className="inline-flex min-h-11 items-center font-semibold text-accent" href="#/league">Standings</a>}>
        <dl className="grid grid-cols-3 gap-2 tabular-nums">
          <Stat label="Record" value={record(me)} />
          <Stat label="Points for" value={pts(me.pointsFor)} />
          {league.settings.waivers.type === 'faab' && league.settings.waivers.budget !== null && me.faabUsed !== null
            ? <Stat label="FAAB left" value={`$${league.settings.waivers.budget - me.faabUsed}`} />
            : <Stat label="Waiver spot" value={me.waiverPosition === null ? 'Unknown' : ordinal(me.waiverPosition)} />}
        </dl>
        <p className="mt-3 text-sm text-dim">{stance ? `Stance: ${STANCE_LABEL[stance]}.` : <>No stance set. <a href="#/more" className="inline-flex min-h-11 items-center font-semibold text-accent">Choose one</a></>}</p>
      </Card>
      <Fold title="Injuries on my team" aside={app.nfl.data ? injured.length : 'Not loaded'} open={injured.length > 0 && injured.length <= 6}>
        {injured.length ? <ul>{injured.map((p) => p && <PlayerRow key={p.id} id={p.id} player={p} tag={me.ir.includes(p.id) ? 'In IR slot' : undefined} />)}</ul>
          : <p className="text-dim">{app.nfl.data ? 'No one on your roster has an injury status.' : 'Injury data is unavailable.'}</p>}
        {app.nfl.data && <p className="mt-2 text-sm text-dim">Source: Sleeper, {ago(app.nfl.data.meta.sources[0]?.updatedAt ?? null)}. Check Sleeper before kickoff.</p>}
      </Fold>
      {picks && (
        <Fold title="Future picks" aside={`${picks.length} total`}>
          <PickList league={league} picks={picks} />
        </Fold>
      )}
    </>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div><dt className="text-sm text-dim">{label}</dt><dd className="text-lg font-semibold">{value}</dd></div>
)

function LineupCheck({ app, league }: { app: AppState; league: League }) {
  if (!league.matchup || !app.nfl.data) return null
  const issues = lineupIssues(league, app.players)
  if (issues.length === 0) return null
  return (
    <section className="rounded-2xl border-2 border-bad bg-card p-4">
      <h2 className="font-semibold">Fix your week {league.matchup.week} lineup</h2>
      <ul className="mt-2 grid gap-1">
        {issues.map((x, i) => (
          <li key={i}>
            {x.kind === 'empty' ? `Your ${x.slot} slot is empty.`
              : x.kind === 'out' ? `${x.player?.name} (${x.slot}) is listed as ${x.player?.injury}.`
              : `${x.player?.name} (${x.slot}) has no NFL team.`}
          </li>
        ))}
      </ul>
    </section>
  )
}

function MatchupCard({ app, league, numbers }: { app: AppState; league: League; numbers: NumbersState }) {
  const forecast = numbers.plan?.forecast
  const { matchup } = league
  if (!matchup) return null
  const opponent = matchup.opponent && teamOf(league, matchup.opponent.rosterId)
  const label = league.phase === 'playoffs' ? `Week ${matchup.week}, playoffs` : `Week ${matchup.week}`
  return (
    <Card title={label} aside={app.league.savedAt ? `Updated ${ago(app.league.savedAt)}` : undefined}>
      {matchup.opponent && opponent ? (
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Score name="You" points={matchup.mine.points} />
          <span className="pb-1 text-sm text-dim">vs</span>
          <Score name={teamLabel(opponent)} points={matchup.opponent.points} right />
        </div>
      ) : <p className="text-dim">No opponent this week.</p>}
      {forecast && <p className="mt-2 text-sm text-dim">Projected {pts(forecast.mine)} to {pts(forecast.theirs)} with the recommended lineup, about a {Math.round(forecast.winChance * 100)}% chance to win.</p>}
      <div className="mt-3 grid gap-2">
        <Lineup app={app} league={league} side={matchup.mine} title="My starters" />
        {matchup.opponent && opponent && <Lineup app={app} league={league} side={matchup.opponent} title={`${teamLabel(opponent)}'s starters`} />}
      </div>
    </Card>
  )
}

const Score = ({ name, points, right }: { name: string; points: number; right?: boolean }) => (
  <div className={`min-w-0 ${right ? 'text-right' : ''}`}>
    <div className="truncate text-sm text-dim">{name}</div>
    <div className="text-3xl font-bold tabular-nums">{pts(points)}</div>
  </div>
)

function Lineup({ app, league, side, title }: { app: AppState; league: League; side: MatchupSide; title: string }) {
  return (
    <Fold title={title}>
      <ul>
        {side.starters.map((id, i) => (
          <PlayerRow key={i} id={id} player={id ? app.players.get(id) : undefined} slot={league.settings.starters[i]?.label} right={id ? pts(side.starterPoints[i] ?? 0) : undefined} />
        ))}
      </ul>
    </Fold>
  )
}

export function PickList({ league, picks }: { league: League; picks: { season: number; round: number; originalRosterId: number }[] }) {
  const owner = picks.length ? [...Map.groupBy(picks, (p) => p.season)] : []
  if (!owner.length) return <p className="text-dim">No future picks.</p>
  return (
    <div className="grid gap-3">
      {owner.map(([season, list]) => (
        <div key={season}>
          <h3 className="text-sm font-semibold text-dim">{season}</h3>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {list.sort((a, b) => a.round - b.round).map((p) => {
              const from = teamOf(league, p.originalRosterId)
              return <li key={`${p.round}-${p.originalRosterId}`} className="max-w-full truncate rounded-lg bg-raised px-2.5 py-1 text-sm"><b>{ordinal(p.round)}</b>{from && ` from ${teamLabel(from)}`}</li>
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
