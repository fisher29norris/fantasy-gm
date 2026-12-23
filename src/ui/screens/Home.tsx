import { futurePicks } from '../../core/picks.ts'
import { lineupIssues } from '../../core/lineup.ts'
import { standings } from '../../core/standings.ts'
import type { League, MatchupSide } from '../../core/types.ts'
import { ago, ordinal, pts, record, STANCE_LABEL, teamLabel, teamOf } from '../format.ts'
import { useMemo } from 'react'
import { buyLow, tagAssets } from '../../core/trade/tags.ts'
import { tradeWindow } from '../../core/trade/context.ts'
import type { Stance } from '../../core/types.ts'
import { Card, Fold, LinkRow, PlayerRow } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import type { NumbersState } from '../useNumbers.ts'
import { Loading } from './Loading.tsx'

export function Home({ app, numbers }: { app: AppState; numbers: NumbersState }) {
  const { trade } = numbers
  const counts = useMemo(() => trade && { sell: tagAssets(trade).filter((t) => t.tag === 'Sell high').length, buy: buyLow(trade).length }, [trade])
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
      {format !== 'redraft' && !stance && <GoalPicker onPick={(s) => app.setLeaguePrefs(league.id, { stance: s })} />}
      {league.matchup ? <MatchupCard app={app} league={league} numbers={numbers} /> : (
        <Card title={league.phase === 'offseason' ? 'Offseason' : 'Matchup'}>
          <p className="text-dim">
            {league.phase === 'offseason'
              ? `The ${league.season} season is over. ${format === 'dynasty' ? 'Rosters and future picks are below.' : 'This league will update when Sleeper renews it.'}`
              : league.phase === 'preseason' ? 'Matchups appear once the season starts.' : `Sleeper lists no matchup for you in week ${league.week}.`}
          </p>
        </Card>
      )}
      <Card title="What to do next">
        <ul>
          <LineupRow league={league} numbers={numbers} />
          <LinkRow href="#/trades" title="See trade ideas" detail={format && !tradeWindow(league, format).open ? 'Trades are closed right now, but you can plan' : 'Offers other managers might accept'} />
          {counts && counts.sell > 0 && <LinkRow href="#/team/values" title={`${counts.sell} ${counts.sell === 1 ? 'player' : 'players'} to sell high`} detail="Others pay more than the app thinks they're worth" />}
          {counts && counts.buy > 0 && <LinkRow href="#/trades/buy" title={`${counts.buy} ${counts.buy === 1 ? 'bargain' : 'bargains'} on other teams`} detail="Players who cost less than the app thinks they're worth" />}
          <LinkRow href="#/players" title="Browse free agents" detail="Players no one in your league owns" />
          <LinkRow href="#/more/guide" title="What the numbers mean" detail="Every number and label in plain words" />
        </ul>
      </Card>
      <Card title={`${ordinal(rank)} of ${league.teams.length}`} aside={<a className="inline-flex min-h-11 items-center font-semibold text-accent" href="#/league">Standings</a>}>
        <dl className="grid grid-cols-3 gap-2 tabular-nums">
          <Stat label="Record" value={record(me)} />
          <Stat label="Points scored" value={pts(me.pointsFor)} />
          {league.settings.waivers.type === 'faab' && league.settings.waivers.budget !== null && me.faabUsed !== null
            ? <Stat label="Waiver budget" value={`$${league.settings.waivers.budget - me.faabUsed}`} />
            : <Stat label="Waiver spot" value={me.waiverPosition === null ? 'Unknown' : ordinal(me.waiverPosition)} />}
        </dl>
        {stance && <p className="mt-3 text-sm text-dim">Your goal: {STANCE_LABEL[stance].toLowerCase()}.</p>}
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

function LineupRow({ league, numbers }: { league: League; numbers: NumbersState }) {
  const { plan } = numbers
  if (!plan) return null
  const move = plan.recommendation?.move
  return <LinkRow href="#/team/lineup" title={move ?? (plan.slots.some((s) => s.id === null) ? 'Fill your empty lineup slot' : 'Your lineup is set')}
    detail={move ? `Adds about ${pts(plan.gain)} points in week ${league.week}` : `No change adds a full point in week ${league.week}`} />
}

/** The goal changes dynasty advice a lot, so ask here instead of hiding it in settings. */
function GoalPicker({ onPick }: { onPick: (s: Stance) => void }) {
  return (
    <Card title="What's your goal in this league?">
      <p className="mb-3 text-sm text-dim">It changes how the app values young players, picks and points now. You can change it under More.</p>
      <div className="grid grid-cols-3 gap-2">
        {(Object.entries(STANCE_LABEL) as [Stance, string][]).map(([id, label]) => <button key={id} type="button" onClick={() => onPick(id)} className="min-h-12 rounded-xl border border-line px-1 text-sm font-semibold text-accent">{label}</button>)}
      </div>
    </Card>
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
  // Before kickoff the live score is 0 to 0, which says nothing, so show the forecast.
  const started = matchup.mine.points > 0 || (matchup.opponent?.points ?? 0) > 0 || !forecast
  const opponent = matchup.opponent && teamOf(league, matchup.opponent.rosterId)
  const label = league.phase === 'playoffs' ? `Week ${matchup.week}, playoffs` : `Week ${matchup.week}`
  return (
    <Card title={label} aside={app.league.savedAt ? `Updated ${ago(app.league.savedAt)}` : undefined}>
      {matchup.opponent && opponent ? (
        <>
          <p className="mb-1 text-sm text-dim">{started ? 'Points scored so far' : 'Projected points'}</p>
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <Score name="You" points={started ? matchup.mine.points : forecast.mine} />
            <span className="pb-1 text-sm text-dim">vs</span>
            <Score name={teamLabel(opponent)} points={started ? matchup.opponent.points : forecast.theirs} right />
          </div>
        </>
      ) : <p className="text-dim">No opponent this week.</p>}
      {forecast && <p className="mt-2 text-sm">{started && `Projected to finish ${pts(forecast.mine)} to ${pts(forecast.theirs)}. `}About a {Math.round(forecast.winChance * 100)}% chance to win with your best lineup.</p>}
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
