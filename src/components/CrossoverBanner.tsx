import type { Benchmarks, Scenario } from '../engine/types'
import { costs, crossoverCacheHit, crossoverVolume } from '../engine/calculator'

const usd = (x: number) => x.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export default function CrossoverBanner({ data, scenario }: { data: Benchmarks; scenario: Scenario }) {
  const c = costs(data, scenario)
  const vol = crossoverVolume(data, scenario)
  const hit = crossoverCacheHit(data, scenario)
  const wins = c.savings > 0
  return (
    <section
      className={`rounded-lg border p-4 ${wins ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50'}`}
      aria-live="polite"
    >
      <p className="font-medium">
        {wins
          ? `Routing + caching saves ${usd(c.savings)}/month (${Math.round((c.savings / c.naive) * 100)}%) at this volume.`
          : `Routing + caching costs ${usd(-c.savings)}/month MORE than a 100% frontier baseline here.`}
      </p>
      <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
        <li>
          {vol === null
            ? 'At this routing mix, routed cost per request is not below the frontier model, so it never breaks even.'
            : `Break-even volume: about ${Math.ceil(vol).toLocaleString()} requests/month (amortizing ${usd(data.infraMonthlyUsd)} cache hosting).`}
        </li>
        <li>
          {hit === null
            ? 'No cache hit rate makes routing win at this volume and mix.'
            : `Minimum cache hit rate to win at this volume: ${Math.round(hit * 100)}%.`}
        </li>
      </ul>
    </section>
  )
}
