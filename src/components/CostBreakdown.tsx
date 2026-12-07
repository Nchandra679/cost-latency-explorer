import type { Benchmarks, Scenario } from '../engine/types'
import { costs } from '../engine/calculator'

const usd = (x: number) => x.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

/** Where the routed bill goes, next to the baseline total, so the saving has a visible source. */
export default function CostBreakdown({ data, scenario }: { data: Benchmarks; scenario: Scenario }) {
  const c = costs(data, scenario)
  const large = data.tiers.large.model
  const small = data.tiers.small.model
  const rows = [
    { label: `First attempts on ${small}`, v: c.parts.small, color: 'bg-indigo-500' },
    { label: `Re-run on ${large} after rejection`, v: c.parts.escalated, color: 'bg-amber-600' },
    { label: `Sent straight to ${large}`, v: c.parts.large, color: 'bg-slate-500' },
    { label: 'Cache lookups', v: c.parts.lookup, color: 'bg-emerald-600' },
    { label: 'Cache hosting (assumed fixed cost)', v: c.parts.infra, color: 'bg-rose-500' },
  ]
  const scale = Math.max(c.naive, c.routed, 1)
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-medium">Where the money goes</h2>
      <p className="mb-3 text-xs text-slate-500">
        Monthly bill at your volume: {usd(c.routed)} routed vs {usd(c.naive)} always using {large}.
      </p>
      <ul className="space-y-2 text-sm">
        <li>
          <div className="flex justify-between">
            <span>Baseline: everything on {large}</span>
            <span className="font-mono">{usd(c.naive)}</span>
          </div>
          <div className="mt-1 h-2 rounded bg-slate-100">
            <div className="h-2 rounded bg-slate-800" style={{ width: `${(c.naive / scale) * 100}%` }} />
          </div>
        </li>
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex justify-between">
              <span>{r.label}</span>
              <span className="font-mono">{usd(r.v)}</span>
            </div>
            <div className="mt-1 h-2 rounded bg-slate-100">
              <div className={`h-2 rounded ${r.color}`} style={{ width: `${(r.v / scale) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
