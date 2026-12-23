import { useEffect, useState } from 'react'
import type { TradeContext } from '../core/trade/context.ts'
import type { TradeIdea } from '../core/trade/finder.ts'

const finished = new WeakMap<TradeContext, TradeIdea[]>()
type State = { ideas: TradeIdea[] | null; error: string | null }

/** Finds trades in a worker. Null ideas means the search is still running. */
export function useTrades(ctx: TradeContext | null): State {
  const [state, setState] = useState<State & { ctx: TradeContext | null }>({ ctx: null, ideas: null, error: null })
  useEffect(() => {
    if (!ctx || finished.has(ctx)) return
    let worker: Worker | undefined
    // Projections arrive one week at a time; wait for a pause instead of restarting the search for each.
    const timer = setTimeout(() => {
      worker = new Worker(new URL('../workers/trades.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<TradeIdea[]>) => { finished.set(ctx, e.data); setState({ ctx, ideas: e.data, error: null }) }
      worker.onerror = () => setState({ ctx, ideas: null, error: 'The trade search failed. Refresh to try again.' })
      worker.postMessage(ctx)
    }, 400)
    return () => { clearTimeout(timer); worker?.terminate() }
  }, [ctx])
  if (ctx && finished.has(ctx)) return { ideas: finished.get(ctx)!, error: null }
  return state.ctx === ctx ? state : { ideas: null, error: null }
}
