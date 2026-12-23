import { useContext, type ReactNode } from 'react'
import type { Asset } from '../../../core/trade/context.ts'
import { OpenPlayer, Position } from '../../parts.tsx'

export const whole = (n: number) => Math.round(n).toLocaleString('en-US')
export const signed = (n: number) => `${n > 0 ? '+' : ''}${(Math.abs(n) < 0.05 ? 0 : n).toFixed(1)}`

/** A player or pick. Tapping a player opens the details unless `onTap` is given. */
export function AssetRow({ asset, note, right, onTap, pressed }: { asset: Asset; note?: string; right?: ReactNode; onTap?: () => void; pressed?: boolean }) {
  const open = useContext(OpenPlayer)
  const tap = onTap ?? (asset.kind === 'player' ? () => open(asset.key) : undefined)
  const Row = tap ? 'button' : 'div'
  return (
    <Row {...(tap && { type: 'button', onClick: tap, 'aria-pressed': pressed })} className="flex min-h-12 w-full items-center gap-2 py-1 text-left">
      <Position label={asset.kind === 'pick' ? 'Pick' : (asset.positions[0] ?? '?')} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{asset.name}</span>
        <span className="block truncate text-sm text-dim">
          {[asset.kind === 'pick' ? asset.detail : asset.detail.split(', ')[1], asset.age && asset.positions[0] !== 'DEF' ? `age ${asset.age}` : null, asset.injury, note].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm tabular-nums">{right ?? <b>{asset.market === null ? 'Not listed' : whole(asset.market)}</b>}</span>
    </Row>
  )
}
