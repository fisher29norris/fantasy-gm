import type { ReactNode } from 'react'
import { isOut } from '../core/lineup.ts'
import type { Player } from '../core/types.ts'

export function Card({ title, aside, children }: { title?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      {title && (
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold">{title}</h2>
          {aside && <span className="shrink-0 text-sm text-dim">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Fold({ title, aside, open, children }: { title: ReactNode; aside?: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details className="group rounded-2xl border border-line bg-card" open={open}>
      <summary className="flex min-h-14 items-center gap-3 px-4 py-2">
        <span className="min-w-0 flex-1 font-semibold">{title}</span>
        {aside && <span className="shrink-0 text-sm text-dim">{aside}</span>}
        <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-dim group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 8 5 5 5-5" /></svg>
      </summary>
      <div className="border-t border-line px-4 py-3">{children}</div>
    </details>
  )
}

export function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl bg-warn-bg px-4 py-3 text-sm text-warn">
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}

export function Button({ children, onClick, quiet, disabled, type = 'button' }: {
  children: ReactNode; onClick?: () => void; quiet?: boolean; disabled?: boolean; type?: 'button' | 'submit'
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`min-h-11 rounded-xl px-4 font-semibold disabled:opacity-60 ${quiet ? 'border border-line bg-card' : 'bg-accent text-on-accent'}`}>
      {children}
    </button>
  )
}

const POSITION_COLOR: Record<string, string> = { QB: 'var(--qb)', RB: 'var(--rb)', WR: 'var(--wr)', TE: 'var(--te)' }

export function Position({ label, position }: { label: string; position?: string }) {
  return (
    <span className="w-11 shrink-0 text-xs leading-tight font-bold" style={{ color: POSITION_COLOR[position ?? label] ?? 'var(--other)' }}>
      {label}
    </span>
  )
}

export function Injury({ player }: { player: Player }) {
  if (!player.injury) return null
  return (
    <span className={`text-sm font-medium ${isOut(player) ? 'text-bad' : 'text-warn'}`}>
      {player.injury}{player.injuryPart ? `, ${player.injuryPart.toLowerCase()}` : ''}
    </span>
  )
}

export function PlayerRow({ id, player, slot, right, tag }: {
  id: string | null; player: Player | undefined; slot?: string; right?: ReactNode; tag?: string
}) {
  const position = player?.positions[0]
  return (
    <li className="flex min-h-12 items-center gap-2 border-b border-line py-1.5 last:border-0">
      <Position label={slot ?? position ?? '?'} position={position} />
      <div className="min-w-0 flex-1">
        <div className={`truncate font-medium ${id === null ? 'text-bad' : ''}`}>
          {id === null ? 'Empty slot' : (player?.name ?? `Unknown player ${id}`)}
        </div>
        {player && (
          <div className="flex flex-wrap gap-x-2 text-sm text-dim">
            <span>{[slot ? position : null, player.team ?? 'No team', player.age && position !== 'DEF' ? `age ${player.age}` : null].filter(Boolean).join(' · ')}</span>
            <Injury player={player} />
            {tag && <span>{tag}</span>}
          </div>
        )}
      </div>
      {right !== undefined && <div className="shrink-0 text-right text-sm tabular-nums">{right}</div>}
    </li>
  )
}
