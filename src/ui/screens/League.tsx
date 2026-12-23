import { futurePicks } from '../../core/picks.ts'
import { standings } from '../../core/standings.ts'
import type { League } from '../../core/types.ts'
import { pts, record, teamLabel } from '../format.ts'
import { Card, Fold, Heading } from '../parts.tsx'
import type { AppState } from '../useApp.ts'
import { PickList } from './Home.tsx'
import { Loading } from './Loading.tsx'
import { Roster } from './Team.tsx'

export function LeagueScreen({ app }: { app: AppState }) {
  const league = app.league.data
  if (!league) return <Loading app={app} />
  const picks = futurePicks(league, app.formatOf(league) === 'dynasty')
  return (
    <>
      <Heading title="Standings">Each team's record, with total points scored this season below it. Tap a team to see its players{picks ? ' and picks' : ''}. League rules are at the bottom.</Heading>
      {standings(league.teams).map(({ rank, team }) => (
        <Fold key={team.rosterId}
          title={<span className="flex min-w-0 gap-3">
            <span className="w-5 shrink-0 text-right text-dim tabular-nums">{rank}</span>
            <span className="min-w-0">
              <span className="block truncate">{teamLabel(team)}{team.rosterId === league.myRosterId && <span className="text-accent"> (you)</span>}</span>
              {team.teamName && <span className="block truncate text-sm font-normal text-dim">{team.manager}</span>}
            </span>
          </span>}
          aside={<span className="block text-right tabular-nums"><b className="block text-ink">{record(team)}</b><span className="text-xs">{pts(team.pointsFor)} pts</span></span>}>
          <Roster league={league} team={team} players={app.players} plain />
          {picks && <><h3 className="mb-2 text-sm font-semibold text-dim">Future picks</h3><PickList league={league} picks={picks.get(team.rosterId) ?? []} /></>}
        </Fold>
      ))}
      <Settings league={league} />
    </>
  )
}

function Settings({ league }: { league: League }) {
  const s = league.settings
  const slots = [...Map.groupBy(s.starters, (x) => x.label)].map(([label, all]) => (all.length > 1 ? `${all.length} ${label}` : label)).join(', ')
  const w = s.waivers
  const weeks = s.playoffWeeks
  const rows: [string, string][] = [
    ['Teams', String(s.teamCount)],
    ['Starters', slots],
    ['Bench, IR, taxi', `${s.bench}, ${s.ir}, ${s.taxi}`],
    ['Waivers', w.type === 'faab' ? `FAAB, $${w.budget ?? '?'} budget, ${w.minBid === null ? 'minimum bid not given' : `$${w.minBid} minimum bid`}` : { rolling: 'Rolling priority', 'reverse-standings': 'Reverse standings', unknown: 'Could not be read' }[w.type]],
    ['Trade deadline', s.tradeDeadlineWeek === undefined ? 'Could not be read' : s.tradeDeadlineWeek === null ? 'None' : `Week ${s.tradeDeadlineWeek}${league.phase !== 'preseason' && league.week > s.tradeDeadlineWeek ? ', passed' : ''}`],
    ['Playoffs', weeks ? `${s.playoffTeams} teams, weeks ${weeks[0]} to ${weeks.at(-1)}` : 'Could not be read'],
  ]
  if (league.draftRounds !== null && league.settings.detectedFormat !== 'redraft') rows.push(['Rookie draft', `${league.draftRounds} rounds`])
  return (
    <>
      <h2 className="mt-3 text-lg font-semibold">League rules</h2>
      {s.gaps.length > 0 && <Card title="Not fully supported"><ul className="list-disc pl-5 text-sm">{s.gaps.map((g) => <li key={g}>{g}</li>)}</ul></Card>}
      <Card>
        <dl className="grid gap-2">
          {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[8rem_1fr] gap-2"><dt className="text-dim">{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </Card>
      <Fold title="Scoring" aside={`${s.scoring.length} rules`}>
        <dl>{s.scoring.map((r) => (
          <div key={r.key} className="flex justify-between gap-3 border-b border-line py-1.5 last:border-0"><dt>{r.label}</dt><dd className="font-medium tabular-nums">{r.points}</dd></div>
        ))}</dl>
        <p className="mt-2 text-sm text-dim">As set in Sleeper.</p>
      </Fold>
    </>
  )
}
