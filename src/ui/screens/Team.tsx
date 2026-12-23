import { futurePicks } from '../../core/picks.ts'
import type { PlayerIndex } from '../../core/players.ts'
import type { League, Player, Team } from '../../core/types.ts'
import { useView } from '../nav.ts'
import { Card, Heading, PlayerRow, Segments } from '../parts.tsx'
import type { NumbersState } from '../useNumbers.ts'
import { Lineup } from './Lineup.tsx'
import { Values } from './Values.tsx'
import type { AppState } from '../useApp.ts'
import { PickList } from './Home.tsx'
import { Loading } from './Loading.tsx'

const VIEWS = [['lineup', 'Lineup'], ['values', 'Trade value'], ['roster', 'Roster']] as const

export function TeamScreen({ app, numbers }: { app: AppState; numbers: NumbersState }) {
  const [view, setView] = useView('team', VIEWS)
  const league = app.league.data
  if (!league) return <Loading app={app} />
  const me = league.teams.find((t) => t.rosterId === league.myRosterId)
  if (!me) return <Card title="No team here"><p className="text-dim">Sleeper shows no roster under your username in this league.</p></Card>
  const picks = futurePicks(league, app.formatOf(league) === 'dynasty')?.get(me.rosterId)
  return (
    <>
      <Segments label="View" options={VIEWS} value={view} onChange={setView} />
      {view === 'lineup' && <Lineup league={league} numbers={numbers} />}
      {view === 'values' && <Values numbers={numbers} />}
      {view === 'roster' && <Heading title="Your roster">Everyone on your team. Tap a player for projections and value.</Heading>}
      {view === 'roster' && <Roster league={league} team={me} players={app.players} />}
      {view === 'roster' && picks && <Card title="Future picks"><PickList league={league} picks={picks} /></Card>}
    </>
  )
}

const ORDER = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF']

export function Roster({ league, team, players, plain }: { league: League; team: Team; players: PlayerIndex; plain?: boolean }) {
  const special = new Set([...team.ir, ...team.taxi])
  const main = team.players.filter((id) => !special.has(id))
  const rank = (p: Player | undefined) => (p ? ORDER.indexOf(p.positions[0] ?? '') : 99)
  const sorted = (ids: string[]) => [...ids].sort((a, b) =>
    rank(players.get(a)) - rank(players.get(b)) || (players.get(a)?.searchRank ?? Infinity) - (players.get(b)?.searchRank ?? Infinity))
  const s = league.settings
  const groups = [
    { title: 'Roster', ids: main, limit: s.starters.length + s.bench },
    { title: 'Injured reserve', ids: team.ir, limit: s.ir },
    { title: 'Taxi squad', ids: team.taxi, limit: s.taxi },
  ].filter((g) => g.ids.length || (g.limit && !plain))
  return groups.map((g) => {
    const list = g.ids.length ? <ul>{sorted(g.ids).map((id) => <PlayerRow key={id} id={id} player={players.get(id)} />)}</ul> : <p className="text-dim">Empty.</p>
    const count = `${g.ids.length} of ${g.limit}`
    return plain
      ? <div key={g.title} className="mb-3"><h3 className="flex justify-between text-sm font-semibold text-dim"><span>{g.title}</span><span>{count}</span></h3>{list}</div>
      : <Card key={g.title} title={g.title} aside={count}>{list}</Card>
  })
}
