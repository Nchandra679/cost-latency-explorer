import { describe, expect, it } from 'vitest'
import raw from '../../public/data/benchmarks.json'

const pct = (p: Record<string, number>) => {
  expect(p.p50).toBeGreaterThan(0)
  expect(p.p95).toBeGreaterThanOrEqual(p.p50)
  expect(p.p99).toBeGreaterThanOrEqual(p.p95)
}

describe('public/data/benchmarks.json schema', () => {
  it('has all tiers with ordered percentiles and prices', () => {
    pct(raw.networkMs)
    for (const t of [raw.tiers.small, raw.tiers.large, raw.tiers.cache]) {
      pct(t.ttftMs)
      // tps is throughput at each latency percentile, so the tail is slower (descending)
      expect(t.tps.p50).toBeGreaterThanOrEqual(t.tps.p95)
      expect(t.tps.p95).toBeGreaterThanOrEqual(t.tps.p99)
      expect(t.tps.p99).toBeGreaterThan(0)
    }
    expect(raw.tiers.large.inputPer1M).toBeGreaterThan(0)
    expect(raw.tiers.small.outputPer1M).toBeGreaterThan(0)
    expect(raw.infraMonthlyUsd).toBeGreaterThanOrEqual(0)
  })
  it('has an ordered per-bucket TTFT split when present', () => {
    const split = (raw as { ttftByBucket?: Record<string, { samples: number; small: Record<string, number>; large: Record<string, number> }> }).ttftByBucket
    if (!split) return
    for (const k of ['short', 'medium', 'long']) {
      expect(split[k].samples).toBeGreaterThan(0)
      pct(split[k].small)
      pct(split[k].large)
    }
  })
  it('has non-empty positive latency samples when present', () => {
    const smp = (raw as { samples?: Record<string, { ttft: Record<string, number[]>; tps: number[] }> }).samples
    if (!smp) return
    for (const t of ['small', 'large']) {
      expect(smp[t].tps.length).toBeGreaterThan(0)
      expect(smp[t].tps.every((x) => x > 0)).toBe(true)
      for (const k of ['short', 'medium', 'long']) {
        expect(smp[t].ttft[k].length).toBeGreaterThan(0)
        expect(smp[t].ttft[k].every((x) => x > 0)).toBe(true)
      }
    }
  })
  it('flags placeholder data until real telemetry is baked in', () => {
    expect(typeof raw.meta.placeholder).toBe('boolean')
  })
})
