import type { TradeContext } from '../core/trade/context.ts'
import { findTrades } from '../core/trade/finder.ts'

/** Runs the search off the main thread so the screen stays responsive. */
self.onmessage = (e: MessageEvent<TradeContext>) => self.postMessage(findTrades(e.data))
