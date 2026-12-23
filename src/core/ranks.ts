import type { PlayerNumbers } from './numbers.ts'

export interface ValueRanks {
  /** Place among players at the same position by trade value: 1 is the most valuable. */
  position: Map<string, number>
  /** The highest trade value of any player, to show how the scale runs. */
  top: number
}

export function valueRanks(players: Iterable<PlayerNumbers>): ValueRanks {
  const priced = [...players].filter((n) => n.market !== null).sort((a, b) => b.market! - a.market!)
  const counts = new Map<string, number>()
  const position = new Map<string, number>()
  for (const n of priced) {
    const pos = n.player.positions[0] ?? '?'
    counts.set(pos, (counts.get(pos) ?? 0) + 1)
    position.set(n.player.id, counts.get(pos)!)
  }
  return { position, top: priced[0]?.market ?? 0 }
}

export type Opinion = 'more' | 'less' | 'same' | 'backup'
/** The app's view of a price. Small gaps aren't worth calling out. Null when there's no price to judge. */
export function priceOpinion(n: PlayerNumbers): Opinion | null {
  if (n.market === null) return null
  if (n.appIndex === null) return 'backup'
  const gap = n.appIndex / n.market - 1
  return Math.abs(gap) < 0.15 ? 'same' : gap > 0 ? 'more' : 'less'
}
