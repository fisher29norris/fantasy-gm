import type { Player } from '../core/types.ts'

/** Shapes of the files that scripts/build-data.ts publishes and the app downloads. */

export interface SourceInfo { name: string; url: string; updatedAt: string | null; detail: string }

export interface DataMeta {
  generatedAt: string
  sources: SourceInfo[]
  players: { total: number; withStatsId: number; conflicts: { id: string; name: string }[] }
}

export interface PlayersFile { generatedAt: string; players: Player[] }
