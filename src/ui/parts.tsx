import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Claim, Recommendation } from '../core/advice.ts'
import { isOut } from '../core/lineup.ts'
import type { Player } from '../core/types.ts'
import { GLOSSARY, type TermId } from './glossary.ts'

/** Names the screen and says what it's for. `help` adds a button that explains its numbers. */
export function Heading({ title, children, help }: { title: string; children: ReactNode; help?: TermId[] }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-sm text-dim">{children}</p>
      </div>
      {help && <Help terms={help} />}
    </div>
  )
}

/** Opens plain-language meanings for the numbers nearby. */
export function Help({ terms }: { terms: TermId[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold text-accent">
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="10" cy="10" r="8" /><path d="M7.8 7.7a2.2 2.2 0 1 1 3 2.1c-.6.3-.8.7-.8 1.4M10 14v.1" /></svg>
        Explain
      </button>
      {open && (
        <Sheet label="What these mean" onClose={() => setOpen(false)}>
          <Meanings terms={terms} />
          <a href="#/more/guide" onClick={() => setOpen(false)} className="flex min-h-11 items-center font-semibold text-accent">See the full guide</a>
        </Sheet>
      )}
    </>
  )
}

export const Meanings = ({ terms }: { terms: readonly TermId[] }) => (
  <dl className="grid gap-4">
    {terms.map((id) => <div key={id}><dt className="font-semibold">{GLOSSARY[id].term}</dt><dd className="mt-0.5 text-[0.9375rem]">{GLOSSARY[id].text}</dd></div>)}
  </dl>
)

/** A panel that slides over the bottom of the screen. */
export function Sheet({ label, header, onClose, children }: { label: string; header?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    // Following a link to another screen should show that screen, not leave it covered.
    const close = () => ref.current?.close()
    window.addEventListener('hashchange', close)
    return () => window.removeEventListener('hashchange', close)
  }, [])
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close() }} aria-label={label}
      className="fixed inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-line bg-card text-left text-ink backdrop:bg-black/50">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">{header ?? <h2 className="py-2 text-xl font-bold">{label}</h2>}</div>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-raised">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** A row that leads to another screen. */
export function LinkRow({ href, title, detail, urgent }: { href: string; title: string; detail: string; urgent?: boolean }) {
  return (
    <li className="border-b border-line last:border-0">
      <a href={href} className="flex min-h-14 items-center gap-3 py-2">
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold ${urgent ? 'text-bad' : ''}`}>{title}</span>
          <span className="block text-sm text-dim">{detail}</span>
        </span>
        <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-dim" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m8 5 5 5-5 5" /></svg>
      </a>
    </li>
  )
}

const TAG_TONE = { 'Sell high': 'bg-warn-bg text-warn', Hold: 'bg-raised text-ink', Shop: 'border border-line text-accent' } as const
export const TagChip = ({ tag }: { tag: keyof typeof TAG_TONE }) => <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${TAG_TONE[tag]}`}>{tag}</span>

/** A number with its unit underneath, so no number stands alone. */
export const Amount = ({ value, unit }: { value: string; unit: string }) => <><b className="text-base">{value}</b><span className="block text-xs text-dim">{unit}</span></>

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
      {label === 'Superflex' ? 'Super flex' : label}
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
  id: string | null; player: Player | undefined; slot?: string; right?: ReactNode; tag?: ReactNode
}) {
  const position = player?.positions[0]
  const open = useContext(OpenPlayer)
  const Row = player ? 'button' : 'div'
  return (
    <li className="border-b border-line last:border-0">
      <Row {...(player && { type: 'button', onClick: () => open(player.id) })} className="flex min-h-12 w-full items-center gap-2 py-1.5 text-left">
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
      </Row>
    </li>
  )
}

/** Opens the detail sheet for a player. */
export const OpenPlayer = createContext<(id: string) => void>(() => undefined)

const KIND_STYLE = { Fact: 'bg-raised text-ink', Projection: 'border border-line text-dim', Opinion: 'bg-warn-bg text-warn' } as const

/** Marks a statement as fact, projection or opinion, so none passes for another. */
export function ClaimLine({ claim }: { claim: Claim }) {
  return (
    <li className="flex items-start gap-2">
      <span className={`mt-0.5 w-20 shrink-0 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold ${KIND_STYLE[claim.kind]}`}>{claim.kind}</span>
      <span className="min-w-0 flex-1">{claim.text}</span>
    </li>
  )
}

export function RecommendationCard({ rec, title }: { rec: Recommendation; title: string }) {
  return (
    <section className="rounded-2xl border-2 border-accent bg-card">
      <div className="p-4">
        <p className="text-sm text-dim">{title}</p>
        <h2 className="mt-0.5 text-lg leading-snug font-bold">{rec.move}</h2>
        <p className="mt-1 text-sm">{rec.confidence} confidence. Helps you {rec.helps === 'Win now' ? 'win now' : rec.helps === 'Build value' ? 'build value' : 'win now and build value'}.</p>
      </div>
      <details className="group border-t border-line">
        <summary className="flex min-h-12 items-center justify-between px-4 font-semibold text-accent">
          Why
          <svg viewBox="0 0 20 20" className="size-4 group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m5 8 5 5 5-5" /></svg>
        </summary>
        <div className="grid gap-3 px-4 pb-4 text-[0.9375rem]">
          <ul className="grid gap-2">{rec.why.map((c) => <ClaimLine key={c.text} claim={c} />)}</ul>
          <p><b>Upside.</b> {rec.upside}</p>
          <p><b>Downside.</b> {rec.downside}</p>
          <p><b>Confidence.</b> {rec.confidenceNote}</p>
        </div>
      </details>
    </section>
  )
}

export function Segments<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl bg-raised p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`min-h-11 flex-1 rounded-lg px-1 text-sm font-semibold ${value === id ? 'bg-card text-ink' : 'text-dim'}`}>{text}</button>
      ))}
    </div>
  )
}
