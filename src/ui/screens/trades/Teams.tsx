import type { TradeContext } from '../../../core/trade/context.ts'
import { Fold } from '../../parts.tsx'
import { AssetRow } from './parts.tsx'

const TONE = { strong: 'bg-accent text-on-accent', average: 'bg-raised text-ink', weak: 'bg-warn-bg text-warn' } as const
const OUTLOOK = { contending: 'Contending', middle: 'In the middle', rebuilding: 'Rebuilding' } as const

export function Teams({ ctx }: { ctx: TradeContext }) {
  const redraft = ctx.format === 'redraft'
  return (
    <>
      <p className="text-sm text-dim">Ranked by the best lineup each team can start in a normal week, using projections. Strong and weak compare teams in this league.</p>
      {[...ctx.teams].sort((a, b) => a.strengthRank - b.strengthRank).map((t) => (
        <Fold key={t.rosterId} title={<span className="block truncate">{t.strengthRank}. {t.name}{t.rosterId === ctx.me && ' (you)'}</span>} aside={redraft ? `${t.strength.toFixed(0)} points` : OUTLOOK[t.outlook]}>
          <ul className="flex flex-wrap gap-1.5">
            {Object.entries(t.grades).map(([pos, g]) => <li key={pos} className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${TONE[g]}`}>{pos} {g}</li>)}
          </ul>
          <p className="mt-3 text-sm text-dim">
            Best lineup {t.strength.toFixed(1)} points. {redraft ? 'Roster' : 'Players and picks'} rank {t.assetRank} of {ctx.teams.length} by market value.
            {t.trades !== null && ` ${t.trades === 0 ? 'No' : t.trades} ${t.trades === 1 ? 'trade' : 'trades'} this season.`}
            {!redraft && t.rosterId !== ctx.me && ' The contending or rebuilding label is the app’s read of their roster and record.'}
          </p>
          <h3 className="mt-3 text-sm font-semibold">Extra players</h3>
          {t.surplus.length ? <ul>{t.surplus.slice(0, 5).map((k) => <li key={k}><AssetRow asset={ctx.assets[k]!} /></li>)}</ul> : <p className="text-sm text-dim">No useful players outside the best lineup.</p>}
        </Fold>
      ))}
    </>
  )
}
