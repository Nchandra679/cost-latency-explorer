export interface Percentiles {
  p50: number
  p95: number
  p99: number
}
export type PercentileKey = keyof Percentiles

export interface TierTelemetry {
  id: 'small' | 'large' | 'cache'
  label: string
  model: string
  samples: number
  /** Time to first token (ms). For the cache tier: total lookup latency. */
  ttftMs: Percentiles
  /** Tokens per second. Ignored for the cache tier. */
  tps: Percentiles
  /** USD per 1M tokens. Zero for the cache tier. */
  inputPer1M: number
  outputPer1M: number
  /** Flat USD per request (cache tier: embedding + lookup). */
  perRequestUsd?: number
}

export type PromptLen = 'all' | 'short' | 'medium' | 'long'
export type PromptBucket = Exclude<PromptLen, 'all'>

/** Per-prompt-length TTFT for the two model tiers. Tokens/sec is not split: it is confounded by output length. */
export interface BucketTtft {
  samples: number
  small: Percentiles
  large: Percentiles
}

/** Empirical per-request samples for one model tier. */
export interface TierSamples {
  /** TTFT (ms) samples grouped by prompt-length bucket. */
  ttft: Record<PromptBucket, number[]>
  /** Throughput (tokens/sec) samples, from completions long enough to measure it reliably. */
  tps: number[]
}

export interface Benchmarks {
  meta: {
    placeholder: boolean
    collectedAt: string
    pricingAsOf: string
    region: string
    promptLengthsTokens: string
    samplesPerTier: number
    notes: string
  }
  networkMs: Percentiles
  /** Fixed monthly cost of hosting the cache (Redis/vector DB). */
  infraMonthlyUsd: number
  tiers: { small: TierTelemetry; large: TierTelemetry; cache: TierTelemetry }
  /** Optional TTFT split by prompt length bucket (absent in older datasets). */
  ttftByBucket?: Record<PromptBucket, BucketTtft>
  /** Optional raw samples; when present, latency percentiles are true mixture quantiles instead of a blend. */
  samples?: { small: TierSamples; large: TierSamples }
}

export interface Scenario {
  /** Requests per month (N) */
  volume: number
  inputTokens: number
  outputTokens: number
  /** Semantic cache hit rate h, 0..1 */
  cacheHit: number
  /** Share routed to the small model r, 0..1 */
  smallShare: number
  /** Small-model validation failure / escalation rate p_fail, 0..1 */
  failRate: number
  /** Which prompt-length bucket's TTFT to use for latency. Absent means all (pooled). Does not affect cost. */
  promptLen?: PromptLen
}

export interface LatencyResult {
  naive: Percentiles
  routed: Percentiles
  /** 'mixture': true quantiles of the simulated request mix. 'blend': weighted average of per-tier percentiles (approximate). */
  method: 'mixture' | 'blend'
}
