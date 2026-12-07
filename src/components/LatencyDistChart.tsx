import { Bar, BarChart, CartesianGrid, Legend, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Benchmarks, LatencyResult } from '../engine/types'

const fmt = (v: unknown) => `${Math.round(Number(v)).toLocaleString()}`

export default function LatencyDistChart({ data, lat }: { data: Benchmarks; lat: LatencyResult }) {
  const rows = (['p50', 'p95', 'p99'] as const).map((k) => ({
    percentile: k.toUpperCase(),
    naive: Math.round(lat.naive[k]),
    routed: Math.round(lat.routed[k]),
  }))
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-medium">End-to-end latency (ms)</h2>
      <p className="mb-2 text-xs text-slate-500">
        {lat.method === 'mixture'
          ? 'Simulated from 300 measured samples per model: unloaded, one home connection, reasoning off. Output length beyond the measured range is extrapolated.'
          : 'Approximate: a weighted blend of per-tier percentiles, not a true quantile.'}
      </p>
      <div className="h-72" role="img" aria-label="Bar chart of p50, p95 and p99 latency for the baseline and for routing plus caching">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ left: 8, right: 16, top: 20, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="percentile" />
            <YAxis label={{ value: 'milliseconds', angle: -90, position: 'insideLeft', fontSize: 12 }} />
            <Tooltip formatter={(v) => `${fmt(v)} ms`} />
            <Legend />
            <Bar dataKey="naive" name={`Always ${data.tiers.large.model}`} fill="#475569" isAnimationActive={false}>
              <LabelList dataKey="naive" position="top" formatter={fmt} fontSize={11} />
            </Bar>
            <Bar dataKey="routed" name="Routed + cached" fill="#4338ca" isAnimationActive={false}>
              <LabelList dataKey="routed" position="top" formatter={fmt} fontSize={11} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Latency in milliseconds</caption>
        <thead>
          <tr>
            <th>Percentile</th>
            <th>Always {data.tiers.large.model}</th>
            <th>Routed + cached</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.percentile}>
              <td>{r.percentile}</td>
              <td>{r.naive}</td>
              <td>{r.routed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
