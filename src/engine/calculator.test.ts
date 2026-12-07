import { describe, expect, it } from 'vitest'
import { costCurve, costs, crossoverCacheHit, crossoverVolume, defaultVolumes, forPromptLength, latency, requestCost } from './calculator'
import { FIXTURE as b } from './fixture'
import type { Scenario } from './types'

const base: Scenario = { volume: 1_000_000, inputTokens: 1000, outputTokens: 500, cacheHit: 0.3, smallShare: 0.6, failRate: 0.1 }
// large: 1000*10/1e6 + 500*30/1e6 = 0.025 ; small: 1000*1/1e6 + 500*2/1e6 = 0.002
const cLarge = 0.025
const cSmall = 0.002
const cCache = 0.00001

describe('costs', () => {
  it('matches the roadmap formula by hand', () => {
    expect(requestCost(b.tiers.large, base)).toBeCloseTo(cLarge, 10)
    const miss = 0.6 * (cSmall + 0.1 * cLarge) + 0.4 * cLarge
    const expected = 100 + 1_000_000 * (0.3 * cCache + 0.7 * miss)
    expect(costs(b, base).routed).toBeCloseTo(expected, 6)
    expect(costs(b, base).naive).toBeCloseTo(1_000_000 * cLarge, 6)
  })
  it('0% cache hit pays no cache cost', () => {
    const s = { ...base, cacheHit: 0 }
    const miss = 0.6 * (cSmall + 0.1 * cLarge) + 0.4 * cLarge
    expect(costs(b, s).routedPerRequest).toBeCloseTo(miss, 10)
  })
  it('100% cache hit costs only the cache lookup plus infra', () => {
    const s = { ...base, cacheHit: 1 }
    expect(costs(b, s).routedPerRequest).toBeCloseTo(cCache, 10)
    expect(costs(b, s).routed).toBeCloseTo(100 + 1_000_000 * cCache, 6)
  })
  it('high retry rate can make routing more expensive than naive', () => {
    const s = { ...base, cacheHit: 0, smallShare: 1, failRate: 1 }
    expect(costs(b, s).routed).toBeGreaterThan(costs(b, s).naive)
    expect(crossoverVolume(b, s)).toBeNull()
  })
  it('zero volume costs only infra', () => {
    const c = costs(b, { ...base, volume: 0 })
    expect(c.naive).toBe(0)
    expect(c.routed).toBe(100)
  })
  it('routing 0% to small with no cache equals naive plus infra', () => {
    const c = costs(b, { ...base, smallShare: 0, cacheHit: 0 })
    expect(c.routed).toBeCloseTo(c.naive + 100, 6)
  })
  it('clamps out-of-range rates', () => {
    expect(costs(b, { ...base, cacheHit: 5 }).routedPerRequest).toBeCloseTo(cCache, 10)
  })
})

describe('crossover', () => {
  it('volume crossover is where routed equals naive', () => {
    const v = crossoverVolume(b, base)!
    const c = costs(b, { ...base, volume: v })
    expect(c.routed).toBeCloseTo(c.naive, 4)
  })
  it('cache-hit crossover is where routed equals naive', () => {
    const s = { ...base, volume: 2000, cacheHit: 0 } // low volume: infra dominates
    const h = crossoverCacheHit(b, s)
    if (h === null) return
    const c = costs(b, { ...s, cacheHit: h })
    expect(Math.abs(c.routed - c.naive)).toBeLessThan(1e-3)
  })
  it('returns 0 when routing already wins without a cache', () => {
    expect(crossoverCacheHit(b, { ...base, cacheHit: 0 })).toBe(0)
  })
  it('returns null when infra cost is unrecoverable at tiny volume', () => {
    expect(crossoverCacheHit(b, { ...base, volume: 10 })).toBeNull()
  })
})

describe('latency', () => {
  it('100% cache hit routes everything through the cache tier', () => {
    const l = latency(b, { ...base, cacheHit: 1 })
    expect(l.routed.p50).toBeCloseTo(10 + 50, 6)
    expect(l.routed.p99).toBeCloseTo(40 + 200, 6)
  })
  it('naive latency is TTFT + tokens/TPS + network on the large tier', () => {
    expect(latency(b, base).naive.p50).toBeCloseTo(600 + (500 / 50) * 1000 + 50, 6)
  })
  it('escalated retries add sequential latency', () => {
    const noFail = latency(b, { ...base, cacheHit: 0, smallShare: 1, failRate: 0 }).routed.p95
    const allFail = latency(b, { ...base, cacheHit: 0, smallShare: 1, failRate: 1 }).routed.p95
    expect(allFail).toBeGreaterThan(noFail)
  })
  it('percentiles are non-decreasing', () => {
    const r = latency(b, base).routed
    expect(r.p50).toBeLessThanOrEqual(r.p95)
    expect(r.p95).toBeLessThanOrEqual(r.p99)
  })
})

describe('curve', () => {
  it('spans 10k to 10M log-spaced', () => {
    const v = defaultVolumes()
    expect(v[0]).toBe(10_000)
    expect(v[v.length - 1]).toBe(10_000_000)
    expect(costCurve(b, base)).toHaveLength(v.length)
  })
})

describe('prompt length split', () => {
  const split = {
    ...b,
    ttftByBucket: {
      short: { samples: 10, small: { p50: 100, p95: 200, p99: 300 }, large: { p50: 400, p95: 500, p99: 600 } },
      medium: { samples: 10, small: { p50: 110, p95: 210, p99: 310 }, large: { p50: 410, p95: 510, p99: 610 } },
      long: { samples: 10, small: { p50: 120, p95: 220, p99: 320 }, large: { p50: 1000, p95: 1500, p99: 2000 } },
    },
  }
  it('returns the pooled data for all or when no split exists', () => {
    expect(forPromptLength(split, 'all')).toBe(split)
    expect(forPromptLength(b, 'long')).toBe(b)
  })
  it('swaps only the model tiers TTFT', () => {
    const x = forPromptLength(split, 'long')
    expect(x.tiers.large.ttftMs.p50).toBe(1000)
    expect(x.tiers.small.ttftMs.p99).toBe(320)
    expect(x.tiers.cache).toBe(split.tiers.cache)
    expect(x.tiers.large.tps).toEqual(split.tiers.large.tps)
  })
  it('changes naive latency by the TTFT difference and leaves cost alone', () => {
    const pooled = latency(split, base).naive.p50
    const long = latency(split, { ...base, promptLen: 'long' }).naive.p50
    expect(long - pooled).toBeCloseTo(1000 - split.tiers.large.ttftMs.p50, 6)
    expect(costs(split, { ...base, promptLen: 'long' })).toEqual(costs(split, base))
  })
})
