import type { Benchmarks, LatencyResult, Scenario } from '../engine/types'
import { costs, crossoverCacheHit, crossoverVolume } from '../engine/calculator'

const usd = (x: number) => x.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const ms = (x: number) => `${Math.round(Math.abs(x)).toLocaleString()} ms`
const pct = (x: number) => `${Math.round(x * 100)}%`

function delta(label: string, routed: number, naive: number): string {
  const d = routed - naive
  if (Math.abs(d) < 25) return `${label} about the same`
  return `${label} ${ms(d)} ${d < 0 ? 'faster' : 'slower'}`
}

export default function CrossoverBanner({ data, scenario, lat }: { data: Benchmarks; scenario: Scenario; lat: LatencyResult }) {
  const c = costs(data, scenario)
  const vol = crossoverVolume(data, scenario)
  const hit = crossoverCacheHit(data, scenario)
  const share = c.naive > 0 ? c.savings / c.naive : 0
  const tone =
    c.savings <= 0 ? 'border-amber-300 bg-amber-50' : share < 0.05 ? 'border-slate-300 bg-slate-50' : 'border-emerald-300 bg-emerald-50'
  const base = `always using ${data.tiers.large.model}`
  const assumptions = `${pct(scenario.cacheHit)} cache hits, ${pct(scenario.smallShare)} routed to the small model, ${pct(scenario.failRate)} escalated`
  return (
    <section className={`rounded-lg border p-4 ${tone}`}>
      <p className="font-medium">
        {c.savings > 0
          ? `Under your assumptions, routing + caching is estimated to save ${usd(c.savings)}/month (${Math.round(share * 100)}%) versus ${base}.`
          : `Under your assumptions, routing + caching is estimated to cost ${usd(-c.savings)}/month more than ${base}.`}
      </p>
      <p className="text-xs text-slate-600">Assumptions: {assumptions}. These are inputs, not measurements.</p>
      <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
        <li>
          Latency vs baseline: {delta('median', lat.routed.p50, lat.naive.p50)}; {delta('p95', lat.routed.p95, lat.naive.p95)};{' '}
          {delta('p99', lat.routed.p99, lat.naive.p99)}.
        </li>
        <li>
          {vol === null
            ? 'At this routing mix, routed cost per request is not below the baseline, so no volume makes it break even.'
            : vol === 0
              ? 'Break-even volume: any volume (no fixed hosting cost to recover).'
              : `Break-even volume: about ${Math.ceil(vol).toLocaleString()} requests/month, to recover ${usd(data.infraMonthlyUsd)}/month of assumed cache hosting.`}
        </li>
        <li>
          {hit === 0
            ? 'Routing alone beats the baseline at this volume, so no cache hits are needed to win.'
            : hit === null
              ? 'No cache hit rate makes it win at this volume. The fixed hosting cost dominates; a higher volume may.'
              : `Minimum cache hit rate to win at this volume: ${Math.round(hit * 100)}%.`}
        </li>
      </ul>
    </section>
  )
}
