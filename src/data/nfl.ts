import type { DataMeta, PlayersFile, SeasonFile } from './files.ts'
import type { Saved } from './store.ts'

export interface NflData { meta: DataMeta; players: PlayersFile; season: SeasonFile }

const file = async <T>(name: string): Promise<T> => {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`Player data returned ${res.status}`)
  return (await res.json()) as T
}

/** Checks the small file first, so the player list downloads only when it has changed. */
export async function fetchNfl(saved: Saved<NflData> | null): Promise<NflData> {
  const meta = await file<DataMeta>('meta.json')
  if (saved?.value.season && saved.value.meta.generatedAt === meta.generatedAt) return saved.value
  const [players, season] = await Promise.all([file<PlayersFile>('players.json'), file<SeasonFile>('season.json')])
  return { meta, players, season }
}
