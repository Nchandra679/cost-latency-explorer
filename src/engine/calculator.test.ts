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
    // the lookup is charged on every request, not only on hits
    const expected = 100 + 1_000_000 * (cCache + 0.7 * miss)
    expect(costs(b, base).routed).toBeCloseTo(expected, 6)
    expect(costs(b, base).naive).toBeCloseTo(1_000_000 * cLarge, 6)
  })
  it('0% cache hit still pays the lookup on every request', () => {
    const s = { ...base, cacheHit: 0 }
    const miss = 0.6 * (cSmall + 0.1 * cLarge) + 0.4 * cLarge
    expect(costs(b, s).routedPerRequest).toBeCloseTo(cCache + miss, 10)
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
  it('routing 0% to small with no cache equals naive plus infra plus lookups', () => {
    const c = costs(b, { ...base, smallShare: 0, cacheHit: 0 })
    expect(c.routed).toBeCloseTo(c.naive + 100 + 1_000_000 * cCache, 6)
  })
  it('clamps out-of-range rates', () => {
    expect(costs(b, { ...base, cacheHit: 5 }).routedPerRequest).toBeCloseTo(cCache, 10)
  })
})

describe('cost breakdown', () => {
  it('parts add up to the routed total', () => {
    for (const sc of [base, { ...base, cacheHit: 0 }, { ...base, smallShare: 1, failRate: 1 }, { ...base, volume: 0 }]) {
      const c = costs(b, sc)
      const sum = c.parts.infra + c.parts.lookup + c.parts.small + c.parts.escalated + c.parts.large
      expect(sum).toBeCloseTo(c.routed, 6)
    }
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

describe('latency (blend fallback, no raw samples)', () => {
  it('labels itself as a blend', () => {
    expect(latency(b, base).method).toBe('blend')
  })
  it('100% cache hit pays only the lookup and one network hop', () => {
    const l = latency(b, { ...base, cacheHit: 1 })
    expect(l.routed.p50).toBeCloseTo(10 + 50, 6)
    expect(l.routed.p99).toBeCloseTo(40 + 200, 6)
  })
  it('naive latency is TTFT + tokens/TPS on the large tier, with no extra network (TTFT already includes it)', () => {
    expect(latency(b, base).naive.p50).toBeCloseTo(600 + (500 / 50) * 1000, 6)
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

describe('latency (true mixture from raw samples)', () => {
  // Constant samples make the mixture exactly predictable: small = 100 + 100*1000/100 = 1100 ms, large = 400 + 100*1000/50 = 2400 ms
  const withSamples = {
    ...b,
    networkMs: { p50: 50, p95: 50, p99: 50 },
    tiers: {
      small: { ...b.tiers.small, ttftMs: { p50: 100, p95: 100, p99: 100 }, tps: { p50: 100, p95: 100, p99: 100 } },
      large: { ...b.tiers.large, ttftMs: { p50: 400, p95: 400, p99: 400 }, tps: { p50: 50, p95: 50, p99: 50 } },
      cache: { ...b.tiers.cache, ttftMs: { p50: 10, p95: 10, p99: 10 } },
    },
    samples: {
      small: { ttft: { short: [100], medium: [100], long: [100] }, tps: [100] },
      large: { ttft: { short: [400], medium: [400], long: [400] }, tps: [50] },
    },
  }
  const sc: Scenario = { ...base, outputTokens: 100, cacheHit: 0, smallShare: 1, failRate: 0 }
  it('labels itself as a mixture', () => {
    expect(latency(withSamples, sc).method).toBe('mixture')
  })
  it('naive and a plain small-model path are exact', () => {
    const l = latency(withSamples, sc)
    expect(l.naive.p50).toBeCloseTo(2400, 6)
    expect(l.routed.p50).toBeCloseTo(10 + 50 + 1100, 6)
  })
  it('a hit pays only the lookup and one network hop', () => {
    expect(latency(withSamples, { ...sc, cacheHit: 1 }).routed.p99).toBeCloseTo(60, 6)
  })
  it('a rare escalation shows up in p99 but not p50 (the blend would hide it)', () => {
    const rare = { ...sc, failRate: 0.05 }
    const m = latency(withSamples, rare)
    expect(m.routed.p50).toBeCloseTo(1160, 6)
    expect(m.routed.p99).toBeCloseTo(1160 + 2400, 6)
    const blend = latency({ ...withSamples, samples: undefined }, rare)
    expect(m.routed.p99).toBeGreaterThan(blend.routed.p99)
  })
  it('is deterministic and ordered', () => {
    const a = latency(withSamples, { ...sc, smallShare: 0.5, failRate: 0.2, cacheHit: 0.3 })
    const c = latency(withSamples, { ...sc, smallShare: 0.5, failRate: 0.2, cacheHit: 0.3 })
    expect(a).toEqual(c)
    expect(a.routed.p50).toBeLessThanOrEqual(a.routed.p95)
    expect(a.routed.p95).toBeLessThanOrEqual(a.routed.p99)
  })
  it('uses the chosen prompt-length bucket for TTFT', () => {
    const bucketed = {
      ...withSamples,
      samples: {
        ...withSamples.samples,
        large: { ttft: { short: [400], medium: [400], long: [1400] }, tps: [50] },
      },
    }
    const long = latency(bucketed, { ...sc, promptLen: 'long' }).naive.p50
    const short = latency(bucketed, { ...sc, promptLen: 'short' }).naive.p50
    expect(long - short).toBeCloseTo(1000, 6)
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
  it('changes naive latency by the TTFT difference and leaves cost alone (blend path)', () => {
    const pooled = latency(split, base).naive.p50
    const long = latency(split, { ...base, promptLen: 'long' }).naive.p50
    expect(long - pooled).toBeCloseTo(1000 - split.tiers.large.ttftMs.p50, 6)
    expect(costs(split, { ...base, promptLen: 'long' })).toEqual(costs(split, base))
  })
})
