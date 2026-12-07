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
        Cost = C_infra + N * [ C_cache + (1-h) * ( r*(C_small + p_fail*C_large) + (1-r)*C_large ) ]. The cache lookup is charged on every
        request because it runs before anyone knows whether it will hit. An escalated request pays for the small attempt and then the large call.
      </p>
      <p className="mt-2 text-sm text-slate-600">
        {data.samples
          ? 'Latency percentiles come from simulating 20,000 requests drawn from the measured samples (fixed seed, so a shared link always shows the same numbers): each request draws a cache lookup and a network hop, then on a miss a small-model attempt (plus the large call after it when escalated) or a large-model call. Percentiles are read from that simulated mix, so a rare slow path such as escalation shows up in p95 and p99. Time to first token and throughput are drawn independently.'
          : 'Latency percentiles are a probability-weighted average of per-tier percentiles. That is an approximation, not a true quantile of the mix, and it can understate the tail.'}{' '}
        Measured time to first token already includes the round trip to the model provider, so no extra network is added to model calls. The
        measured network figure stands in for the one extra hop a routed request makes to a hosted cache or router.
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
        <li>
          Answer quality is not measured: nothing here checks that small-model answers, or cached answers, are good enough for your requests.
        </li>
        <li>
          Latency was measured one request at a time with no load, so real tail latency will be higher. The p95 and p99 figures rest on 300 samples and are uncertain.
        </li>
        <li>
          Newer models exist: OpenAI also lists a newer large model (gpt-6.2-sol) at the same price as the one measured, so its speed may differ from
          the figures shown.
        </li>
        <li>
          Full methodology, a worked example and the complete list of limitations are in the <code>docs/</code> folder of the repository.
        </li>
      </ul>
    </details>
  )
}
