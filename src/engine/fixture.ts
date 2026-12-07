import type { Benchmarks } from './types'

/** Fixed numbers for tests. Independent of public/data/benchmarks.json. */
export const FIXTURE: Benchmarks = {
  meta: { placeholder: true, collectedAt: 'test', pricingAsOf: 'test', region: 'test', promptLengthsTokens: 'test', samplesPerTier: 0, notes: '' },
  networkMs: { p50: 50, p95: 100, p99: 200 },
  infraMonthlyUsd: 100,
  tiers: {
    small: { id: 'small', label: 'small', model: 's', samples: 0, ttftMs: { p50: 200, p95: 500, p99: 900 }, tps: { p50: 100, p95: 50, p99: 25 }, inputPer1M: 1, outputPer1M: 2 },
    large: { id: 'large', label: 'large', model: 'l', samples: 0, ttftMs: { p50: 600, p95: 1500, p99: 3000 }, tps: { p50: 50, p95: 25, p99: 10 }, inputPer1M: 10, outputPer1M: 30 },
    cache: { id: 'cache', label: 'cache', model: 'c', samples: 0, ttftMs: { p50: 10, p95: 20, p99: 40 }, tps: { p50: 1, p95: 1, p99: 1 }, inputPer1M: 0, outputPer1M: 0, perRequestUsd: 0.00001 },
  },
}
