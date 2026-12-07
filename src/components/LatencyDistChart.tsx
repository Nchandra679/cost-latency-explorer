import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Benchmarks, Scenario } from '../engine/types'
import { latency } from '../engine/calculator'

export default function LatencyDistChart({ data, scenario }: { data: Benchmarks; scenario: Scenario }) {
  const l = latency(data, scenario)
  const rows = (['p50', 'p95', 'p99'] as const).map((k) => ({
    percentile: k.toUpperCase(),
    naive: Math.round(l.naive[k]),
    routed: Math.round(l.routed[k]),
  }))
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-medium">End-to-end latency (ms)</h2>
      <p className="mb-2 text-xs text-slate-500">
        {l.method === 'mixture'
          ? 'Simulated from 300 measured samples per model: unloaded, one home connection, reasoning off.'
          : 'Approximate: a weighted blend of per-tier percentiles, not a true quantile.'}
      </p>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ left: 8, right: 16, top: 8 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="percentile" />
            <YAxis />
            <Tooltip formatter={(v) => `${Number(v).toLocaleString()} ms`} />
            <Legend />
            <Bar dataKey="naive" name="Naive (100% frontier)" fill="#94a3b8" isAnimationActive={false} />
            <Bar dataKey="routed" name="Routed + cached" fill="#4f46e5" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
