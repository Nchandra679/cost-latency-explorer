import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Benchmarks, Scenario } from '../engine/types'
import { costCurve } from '../engine/calculator'

const usd = (x: number) => x.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const compact = (x: number) => Intl.NumberFormat(undefined, { notation: 'compact' }).format(x)

export default function CostCurveChart({ data, scenario }: { data: Benchmarks; scenario: Scenario }) {
  const points = costCurve(data, scenario)
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-2 font-medium">Monthly cost vs. request volume</h2>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ left: 8, right: 16, top: 8 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="volume" scale="log" type="number" domain={[1e4, 1e7]} tickFormatter={compact} />
            <YAxis tickFormatter={(v: number) => `$${compact(v)}`} />
            <Tooltip formatter={(v) => usd(Number(v))} labelFormatter={(l) => `${Number(l).toLocaleString()} req/mo`} />
            <Legend />
            <Line type="monotone" dataKey="naive" name="Naive (100% frontier)" stroke="#64748b" dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="routed" name="Routed + cached" stroke="#4f46e5" dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
