import type { Benchmarks, PercentileKey, Percentiles, PromptLen, Scenario, TierTelemetry } from './types'

const PCTS: PercentileKey[] = ['p50', 'p95', 'p99']
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** USD for one request on a token-priced tier. */
export function requestCost(t: TierTelemetry, s: Scenario): number {
  return (s.inputTokens * t.inputPer1M + s.outputTokens * t.outputPer1M) / 1e6
}

export interface CostBreakdown {
  naive: number
  routed: number
  /** Expected routed cost per request, excluding fixed infra. */
  routedPerRequest: number
  largePerRequest: number
  savings: number
}

/**
 * Cost_total = C_infra + N * [ h*C_cache + (1-h) * ( r*(C_small + p_fail*C_large) + (1-r)*C_large ) ]
 * Naive baseline = N * C_large (100% frontier model).
 */
export function costs(b: Benchmarks, s: Scenario): CostBreakdown {
  const h = clamp01(s.cacheHit)
  const r = clamp01(s.smallShare)
  const p = clamp01(s.failRate)
  const cLarge = requestCost(b.tiers.large, s)
  const cSmall = requestCost(b.tiers.small, s)
  const cCache = b.tiers.cache.perRequestUsd ?? 0
  const miss = r * (cSmall + p * cLarge) + (1 - r) * cLarge
  const routedPerRequest = h * cCache + (1 - h) * miss
  const naive = s.volume * cLarge
  const routed = b.infraMonthlyUsd + s.volume * routedPerRequest
  return { naive, routed, routedPerRequest, largePerRequest: cLarge, savings: naive - routed }
}

/**
 * Smallest monthly volume at which routed+cached becomes cheaper than naive.
 * 0 when there is no fixed cost to amortize; null when routing never wins at this mix.
 */
export function crossoverVolume(b: Benchmarks, s: Scenario): number | null {
  const { routedPerRequest, largePerRequest } = costs(b, s)
  const saving = largePerRequest - routedPerRequest
  if (saving <= 0) return null
  if (b.infraMonthlyUsd <= 0) return 0
  return b.infraMonthlyUsd / saving
}

/**
 * Minimum cache hit rate (0..1) at the scenario's volume where routed+cached beats naive.
 * Binary search; returns 0 if it already wins with no cache, null if it never wins.
 */
export function crossoverCacheHit(b: Benchmarks, s: Scenario): number | null {
  const gap = (h: number) => {
    const c = costs(b, { ...s, cacheHit: h })
    return c.routed - c.naive
  }
  if (gap(0) < 0) return 0
  if (gap(1) >= 0) return null
  let lo = 0
  let hi = 1
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (gap(mid) < 0) hi = mid
    else lo = mid
  }
  return hi
}

function tierLatency(t: TierTelemetry, k: PercentileKey, outputTokens: number, networkMs: number): number {
  const gen = t.id === 'cache' ? 0 : (outputTokens / t.tps[k]) * 1000
  return t.ttftMs[k] + gen + networkMs
}

/** Benchmarks with the model tiers' TTFT replaced by the chosen prompt-length bucket. Pooled when 'all' or no split exists. */
export function forPromptLength(b: Benchmarks, len: PromptLen = 'all'): Benchmarks {
  if (len === 'all' || !b.ttftByBucket) return b
  const x = b.ttftByBucket[len]
  return {
    ...b,
    tiers: {
      ...b.tiers,
      small: { ...b.tiers.small, ttftMs: x.small },
      large: { ...b.tiers.large, ttftMs: x.large },
    },
  }
}

export interface LatencyResult {
  naive: Percentiles
  routed: Percentiles
}

/**
 * L_req = TTFT + output_tokens / TPS + L_network, per percentile, per tier.
 * Escalated retries are sequential: small attempt then large.
 * KNOWN LIMITATION: percentiles of the routed mix are a probability-weighted blend of per-tier
 * percentiles, not a true mixture quantile. Document this in the methodology drawer.
 */
export function latency(base: Benchmarks, s: Scenario): LatencyResult {
  const b = forPromptLength(base, s.promptLen)
  const h = clamp01(s.cacheHit)
  const r = clamp01(s.smallShare)
  const p = clamp01(s.failRate)
  const naive = {} as Percentiles
  const routed = {} as Percentiles
  for (const k of PCTS) {
    const net = b.networkMs[k]
    const large = tierLatency(b.tiers.large, k, s.outputTokens, net)
    const small = tierLatency(b.tiers.small, k, s.outputTokens, net)
    const hit = tierLatency(b.tiers.cache, k, s.outputTokens, net)
    const escalated = small + large
    const miss = r * ((1 - p) * small + p * escalated) + (1 - r) * large
    naive[k] = large
    routed[k] = h * hit + (1 - h) * miss
  }
  return { naive, routed }
}

export interface CurvePoint {
  volume: number
  naive: number
  routed: number
}

/** Log-spaced volumes from 10k to 10M requests/month. */
export function defaultVolumes(points = 25, min = 1e4, max = 1e7): number[] {
  const a = Math.log10(min)
  const z = Math.log10(max)
  return Array.from({ length: points }, (_, i) => Math.round(10 ** (a + ((z - a) * i) / (points - 1))))
}

export function costCurve(b: Benchmarks, s: Scenario, volumes = defaultVolumes()): CurvePoint[] {
  return volumes.map((volume) => {
    const c = costs(b, { ...s, volume })
    return { volume, naive: c.naive, routed: c.routed }
  })
}
