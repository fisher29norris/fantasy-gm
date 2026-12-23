import { describe, expect, it } from 'vitest'
import { pickAsset, tradeWindow, type Asset, type TeamProfile, type TradeContext } from '../src/core/trade/context.ts'
import { evaluateSide, evaluateTrade, isValid, packageValue, teamOf } from '../src/core/trade/evaluate.ts'
import { findTrades } from '../src/core/trade/finder.ts'
import { buyLow, tagAssets } from '../src/core/trade/tags.ts'
import type { League } from '../src/core/types.ts'

const asset = (key: string, position: string, typical: number, market: number, more: Partial<Asset> = {}): Asset => ({
  key, kind: 'player', name: `Player ${key}`, positions: [position], detail: `${position}, XX`, age: 26, injury: null, typical, market, app: market, worth: market, trend: 0, marketKnowsMore: false, ...more,
})
const pick = (owner: number, market: number): Asset => ({ ...asset(pickAsset(2027, 1, owner), '', 0, market), kind: 'pick', positions: [], name: '2027 1st', app: null, age: null })
const team = (rosterId: number, assets: string[], more: Partial<TeamProfile> = {}): TeamProfile => ({
  rosterId, name: `Team ${rosterId}`, manager: `manager${rosterId}`, assets, parked: [], strength: 0, strengthRank: rosterId, assetRank: rosterId, outlook: 'contending',
  grades: { RB: 'average', WR: 'average' }, points: {}, surplus: [], trades: null, ...more,
})
/** I have spare receivers and a hole at running back. Team 2 is the reverse. */
const context = (more: Partial<TradeContext> = {}): TradeContext => ({
  format: 'dynasty', me: 1, stance: 'contending', stanceIsGuess: false,
  slots: [{ label: 'RB', eligible: ['RB'] }, { label: 'WR', eligible: ['WR'] }], fillers: [], rosterLimit: 4, replacement: { RB: 5, WR: 5 }, leagueTrades: null,
  assets: Object.fromEntries([
    asset('w1', 'WR', 16, 5000), asset('w2', 'WR', 15, 4600), asset('r1', 'RB', 6, 800),
    asset('R1', 'RB', 16, 5000), asset('R2', 'RB', 15, 4500), asset('W1', 'WR', 6, 800), pick(1, 2000), pick(2, 2500),
  ].map((a) => [a.key, a])),
  teams: [
    team(1, ['w1', 'w2', 'r1', pickAsset(2027, 1, 1)], { grades: { RB: 'weak', WR: 'strong' }, surplus: ['w2'] }),
    team(2, ['R1', 'R2', 'W1', pickAsset(2027, 1, 2)], { grades: { RB: 'strong', WR: 'weak' }, surplus: ['R2'] }),
  ],
  ...more,
})
const swap = (give: string, get: string) => [{ key: give, from: 1, to: 2 }, { key: get, from: 2, to: 1 }]

describe('trade math', () => {
  it('values one star above two lesser players who add up to the same total', () => {
    expect(packageValue([3000, 3000])).toBeLessThan(6000)
    expect(packageValue([3000])).toBeCloseTo(3000)
  })
  it('measures both lineups', () => {
    const ctx = context()
    expect(evaluateSide(ctx, teamOf(ctx, 1), swap('w2', 'R2')).lineup).toBeCloseTo(9)
    expect(evaluateSide(ctx, teamOf(ctx, 2), swap('w2', 'R2')).lineup).toBeCloseTo(9)
  })
  it('gives no credit for filling a hole a free agent could fill', () => {
    const ctx = context({ fillers: [{ id: 'free:x', positions: ['RB'], points: 12 }] })
    expect(evaluateSide(ctx, teamOf(ctx, 1), swap('w2', 'R2')).lineup).toBeCloseTo(3)
  })
  it('cuts players when a trade breaks the roster limit, and ignores IR spots', () => {
    const uneven = [...swap('w2', 'R2'), { key: 'W1', from: 2, to: 1 }]
    const tight = context({ rosterLimit: 3 })
    expect(evaluateSide(tight, teamOf(tight, 1), uneven).cuts).toEqual(['r1'])
    const parked = context({ rosterLimit: 3 })
    parked.teams[0]!.parked = ['r1']
    expect(evaluateSide(parked, teamOf(parked, 1), uneven).cuts).toEqual([])
  })
})

describe('trade calculator', () => {
  it('accepts a swap that fixes a hole at a fair price', () => {
    expect(evaluateTrade(context(), swap('w2', 'R2'))).toMatchObject({ verdict: 'Accept', winner: null })
  })
  it('negotiates an unfair offer into one that works for both', () => {
    const ctx = context()
    const result = evaluateTrade(ctx, swap('w1', 'W1'))
    expect(result.winner).toMatchObject({ rosterId: 2 })
    expect(result.verdict).toBe('Negotiate')
    expect(result.counter!.me.benefit).toBeGreaterThan(result.me.benefit)
    expect(isValid(ctx, result.counter!.transfers)).toBe(true)
  })
  it('rejects when no small change helps', () => {
    const ctx = context()
    for (const k of ['R1', 'R2', pickAsset(2027, 1, 2)]) ctx.assets[k] = { ...ctx.assets[k]!, market: 100, worth: 100, typical: 0 }
    expect(evaluateTrade(ctx, swap('w1', 'W1'))).toMatchObject({ verdict: 'Reject', counter: null })
  })
  it('names pieces no source prices and lowers confidence', () => {
    const ctx = context()
    ctx.assets.W1 = { ...ctx.assets.W1!, market: null, worth: 0 }
    const result = evaluateTrade(ctx, [...swap('w2', 'R2'), { key: 'W1', from: 2, to: 1 }])
    expect(result.unpriced.map((a) => a.key)).toEqual(['W1'])
    expect(result.confidence).toBe('Low')
  })
  it('handles three teams', () => {
    const ctx = context()
    ctx.assets.X = asset('X', 'WR', 10, 4500)
    ctx.teams.push(team(3, ['X']))
    const result = evaluateTrade(ctx, [{ key: 'w2', from: 1, to: 3 }, { key: 'X', from: 3, to: 2 }, { key: 'R2', from: 2, to: 1 }])
    expect(result.sides).toHaveLength(3)
    expect(result.verdict).toBe('Accept')
  })
})

describe('trade finder', () => {
  it('finds the swap that helps both teams, within the rules', () => {
    const ctx = context()
    const ideas = findTrades(ctx)
    expect(ideas.length).toBeGreaterThan(0)
    for (const offer of ideas.flatMap((i) => i.offers)) {
      expect(isValid(ctx, offer.transfers)).toBe(true)
      expect(offer.them.lineup).toBeGreaterThanOrEqual(0.5)
      expect(offer.ratio).toBeGreaterThanOrEqual(0.9)
      expect(offer.ratio).toBeLessThan(1.16)
      expect(offer.whyYes.length * offer.whyNo.length).toBeGreaterThan(0)
    }
    expect(ideas.every((i) => i.offers.some((o) => o.tier === 'Fair'))).toBe(true)
  })
  it("never spends a rebuild's future on older players", () => {
    const ctx = context({ stance: 'rebuilding' })
    ctx.assets.R1 = { ...ctx.assets.R1!, age: 29 }
    for (const o of findTrades(ctx).flatMap((i) => i.offers)) {
      if (o.gives.includes(pickAsset(2027, 1, 1))) expect(o.gets).toContain(pickAsset(2027, 1, 2))
    }
  })
  it('offers nothing when the other team gains nothing', () => {
    const ctx = context()
    ctx.assets.W1 = { ...ctx.assets.W1!, typical: 30 }
    ctx.assets.r1 = { ...ctx.assets.r1!, typical: 0 }
    expect(findTrades(ctx)).toEqual([])
  })
})

describe('labels', () => {
  it('sells what the market overrates and lists bargains on other teams', () => {
    const ctx = context()
    ctx.assets.w1 = { ...ctx.assets.w1!, app: 3000 }
    ctx.assets.R1 = { ...ctx.assets.R1!, app: 7000 }
    const tags = new Map(tagAssets(ctx).map((t) => [t.asset.key, t.tag]))
    expect(tags.get('w1')).toBe('Sell high')
    expect(tags.get('w2')).toBe('Shop')
    expect(tags.get('r1')).toBe('Hold')
    expect(buyLow(ctx).map((b) => b.asset.key)).toEqual(['R1'])
    // A hurt bargain drops below a healthy one.
    ctx.assets.R1 = { ...ctx.assets.R1!, injury: 'IR', marketKnowsMore: true }
    ctx.assets.R2 = { ...ctx.assets.R2!, app: 5600 }
    expect(buyLow(ctx).map((b) => b.asset.key)).toEqual(['R2', 'R1'])
  })
})

describe('trade deadline', () => {
  const league = (week: number, more: Partial<League> = {}) => ({ week, phase: 'regular', tradesAllowed: true, settings: { tradeDeadlineWeek: 10 }, ...more }) as League
  it('closes after the deadline week', () => {
    expect(tradeWindow(league(10), 'dynasty')).toEqual({ open: true })
    expect(tradeWindow(league(11), 'dynasty')).toMatchObject({ open: false, reopens: true })
    expect(tradeWindow(league(11), 'redraft')).toMatchObject({ open: false, reopens: false })
    expect(tradeWindow(league(12, { settings: { tradeDeadlineWeek: null } as League['settings'] }), 'dynasty')).toEqual({ open: true })
    expect(tradeWindow(league(3, { tradesAllowed: false }), 'dynasty')).toMatchObject({ open: false })
  })
})
