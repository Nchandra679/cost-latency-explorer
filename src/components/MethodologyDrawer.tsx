import type { Benchmarks } from '../engine/types'

export default function MethodologyDrawer({ data }: { data: Benchmarks }) {
  const m = data.meta
  return (
    <details className="rounded-lg border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer font-medium">Methodology and assumptions</summary>
      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-slate-500">Collected</dt><dd>{m.collectedAt}</dd>
        <dt className="text-slate-500">Pricing as of</dt><dd>{m.pricingAsOf}</dd>
        <dt className="text-slate-500">Region</dt><dd>{m.region}</dd>
        <dt className="text-slate-500">Prompt lengths</dt><dd>{m.promptLengthsTokens}</dd>
        <dt className="text-slate-500">Samples per tier</dt><dd>{m.samplesPerTier}</dd>
        <dt className="text-slate-500">Models</dt>
        <dd>{Object.values(data.tiers).map((t) => `${t.label}: ${t.model}`).join('; ')}</dd>
        <dt className="text-slate-500">Notes</dt><dd>{m.notes}</dd>
      </dl>
      <p className="mt-3 text-sm text-slate-600">
        Cost = C_infra + N * [ h*C_cache + (1-h) * ( r*(C_small + p_fail*C_large) + (1-r)*C_large ) ].
        Latency = TTFT + output tokens / TPS + network, per percentile. Escalated retries add the small attempt before the large one.
        Routed percentiles are a probability-weighted blend of per-tier percentiles, an approximation rather than an exact mixture quantile.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
        <li>
          Infrastructure: ${data.infraMonthlyUsd}/month is an assumed fixed cost for a small managed cache, not a measured value.
        </li>
        <li>
          Cache tier: measured against a local semantic cache (Redis plus an in-memory cosine index, 0.90 similarity threshold), with
          embedding time included in lookup latency. It is not a hosted vector database, so hosted latency will differ.
        </li>
        <li>
          Network: measured from a home internet connection, not a cloud region. Absolute latencies will vary by location.
        </li>
        <li>
          {data.ttftByBucket
            ? 'Latency defaults to all prompt lengths pooled. The prompt-length selector swaps in time to first token for short, medium or long prompts. In this data the median barely changes with prompt length (up to about 1,700 tokens); only the tail varies, and each bucket has just ' +
              Object.values(data.ttftByBucket).map((b) => b.samples).join(' / ') +
              ' samples, so p95 and p99 are noisy (p99 is effectively the slowest request).'
            : 'Latency is pooled across short, medium and long prompts.'}{' '}
          Tokens per second is not split by prompt length because it depends on output length, which the long prompts kept very short.
          The prompt-length selector affects latency only, never cost.
        </li>
        <li>
          Cache hit rate is a slider you set. The benchmark measures lookup speed, not how often real traffic would hit.
        </li>
      </ul>
    </details>
  )
}
