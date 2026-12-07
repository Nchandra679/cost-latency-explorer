import type { Benchmarks, LatencyResult, PercentileKey, Percentiles, PromptLen, Scenario, TierTelemetry } from './types'

const PCTS: PercentileKey[] = ['p50', 'p95', 'p99']
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** USD for one request on a token-priced tier. */
export function requestCost(t: TierTelemetry, s: Scenario): number {
  return (s.inputTokens * t.inputPer1M + s.outputTokens * t.outputPer1M) / 1e6
}

/** Monthly USD by component of the routed bill. Sums to the routed total. */
export interface CostParts {
  infra: number
  /** Cache lookups, charged on every request. */
  lookup: number
  /** First attempts on the small model. */
  small: number
  /** Large-model calls made after a small attempt was rejected. */
  escalated: number
  /** Requests sent straight to the large model. */
  large: number
}

export interface CostBreakdown {
  naive: number
  parts: CostParts
  routed: number
  /** Expected routed cost per request, excluding fixed infra. */
  routedPerRequest: number
  largePerRequest: number
  savings: number
}

/**
 * Cost_total = C_infra + N * [ C_cache + (1-h) * ( r*(C_small + p_fail*C_large) + (1-r)*C_large ) ]
 * Naive baseline = N * C_large (every request on the large model).
 *
 * DEVIATION FROM THE ROADMAP FORMULA, which charges the lookup only on hits (h*C_cache): every request
 * must query the cache before it is known to be a hit or a miss, so C_cache applies to all N requests.
 * A hit costs only the lookup. The two forms are identical while C_cache is 0.
 */
export function costs(b: Benchmarks, s: Scenario): CostBreakdown {
  const h = clamp01(s.cacheHit)
  const r = clamp01(s.smallShare)
  const p = clamp01(s.failRate)
  const cLarge = requestCost(b.tiers.large, s)
  const cSmall = requestCost(b.tiers.small, s)
  const cCache = b.tiers.cache.perRequestUsd ?? 0
  const miss = r * (cSmall + p * cLarge) + (1 - r) * cLarge
  const routedPerRequest = cCache + (1 - h) * miss
  const naive = s.volume * cLarge
  const routed = b.infraMonthlyUsd + s.volume * routedPerRequest
  const n = s.volume
  const parts: CostParts = {
    infra: b.infraMonthlyUsd,
    lookup: n * cCache,
    small: n * (1 - h) * r * cSmall,
    escalated: n * (1 - h) * r * p * cLarge,
    large: n * (1 - h) * (1 - r) * cLarge,
  }
  return { naive, parts, routed, routedPerRequest, largePerRequest: cLarge, savings: naive - routed }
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

function tierLatency(t: TierTelemetry, k: PercentileKey, outputTokens: number): number {
  return t.ttftMs[k] + (outputTokens / t.tps[k]) * 1000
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

/**
 * Latency model, per request:
 *   naive  = TTFT_large + output_tokens / TPS_large
 *   routed = lookup + network_hop + ( hit ? 0 : small attempt, plus the large call after it when escalated, or the large call alone )
 * Measured TTFT already includes the client-to-provider round trip, so no extra network is added to model calls.
 * The measured network figure stands in for the extra hop to a hosted cache/router that a routed request makes once.
 * Escalations are sequential: the small attempt completes, then the large call runs.
 */
export function latency(base: Benchmarks, s: Scenario): LatencyResult {
  return base.samples ? mixtureLatency(base, s) : blendLatency(base, s)
}

/** Fallback for datasets without raw samples. Weighted average of per-tier percentiles: NOT a true quantile of the mix. */
function blendLatency(base: Benchmarks, s: Scenario): LatencyResult {
  const b = forPromptLength(base, s.promptLen)
  const h = clamp01(s.cacheHit)
  const r = clamp01(s.smallShare)
  const p = clamp01(s.failRate)
  const naive = {} as Percentiles
  const routed = {} as Percentiles
  for (const k of PCTS) {
    const large = tierLatency(b.tiers.large, k, s.outputTokens)
    const small = tierLatency(b.tiers.small, k, s.outputTokens)
    const front = b.tiers.cache.ttftMs[k] + b.networkMs[k]
    const miss = r * ((1 - p) * small + p * (small + large)) + (1 - r) * large
    naive[k] = large
    routed[k] = front + (1 - h) * miss
  }
  return { naive, routed, method: 'blend' }
}

const DRAWS = 20_000

/** mulberry32: small seeded PRNG so results are identical on every load and every slider position. */
function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const STREAMS = ['lookup', 'net', 'hit', 'route', 'fail', 'ttftS', 'tpsS', 'ttftL', 'tpsL', 'ttftE', 'tpsE', 'ttftN', 'tpsN'] as const
type Stream = (typeof STREAMS)[number]
let streams: Record<Stream, Float64Array> | null = null

/** Fixed uniform streams (common random numbers) so the mixture varies smoothly as sliders move. */
function getStreams(): Record<Stream, Float64Array> {
  if (!streams) {
    const rnd = prng(20261206)
    const out = {} as Record<Stream, Float64Array>
    for (const name of STREAMS) {
      const a = new Float64Array(DRAWS)
      for (let i = 0; i < DRAWS; i++) a[i] = rnd()
      out[name] = a
    }
    streams = out
  }
  return streams
}

/** Quantile function through the three known percentiles (flat below p50 and above p99). */
function quantileFromPcts(p: Percentiles, u: number): number {
  if (u <= 0.5) return p.p50
  if (u <= 0.95) return p.p50 + ((u - 0.5) / 0.45) * (p.p95 - p.p50)
  if (u <= 0.99) return p.p95 + ((u - 0.95) / 0.04) * (p.p99 - p.p95)
  return p.p99
}

const pick = (a: number[], u: number) => a[Math.min(a.length - 1, Math.floor(u * a.length))]

function nearestRank(sorted: Float64Array, q: number): number {
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]
}

function mixtureLatency(b: Benchmarks, s: Scenario): LatencyResult {
  const smp = b.samples!
  const len = s.promptLen ?? 'all'
  const pool = (t: { ttft: Record<string, number[]> }) =>
    len === 'all' ? Object.values(t.ttft).flat() : t.ttft[len] ?? Object.values(t.ttft).flat()
  const ttftS = pool(smp.small)
  const ttftL = pool(smp.large)
  const h = clamp01(s.cacheHit)
  const r = clamp01(s.smallShare)
  const p = clamp01(s.failRate)
  const gen = s.outputTokens * 1000
  const u = getStreams()
  const naive = new Float64Array(DRAWS)
  const routed = new Float64Array(DRAWS)
  for (let i = 0; i < DRAWS; i++) {
    const large = pick(ttftL, u.ttftL[i]) + gen / pick(smp.large.tps, u.tpsL[i])
    naive[i] = pick(ttftL, u.ttftN[i]) + gen / pick(smp.large.tps, u.tpsN[i])
    let t = quantileFromPcts(b.tiers.cache.ttftMs, u.lookup[i]) + quantileFromPcts(b.networkMs, u.net[i])
    if (u.hit[i] >= h) {
      if (u.route[i] < r) {
        t += pick(ttftS, u.ttftS[i]) + gen / pick(smp.small.tps, u.tpsS[i])
        if (u.fail[i] < p) t += pick(ttftL, u.ttftE[i]) + gen / pick(smp.large.tps, u.tpsE[i])
      } else {
        t += large
      }
    }
    routed[i] = t
  }
  naive.sort()
  routed.sort()
  const pc = (a: Float64Array): Percentiles => ({ p50: nearestRank(a, 0.5), p95: nearestRank(a, 0.95), p99: nearestRank(a, 0.99) })
  return { naive: pc(naive), routed: pc(routed), method: 'mixture' }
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
