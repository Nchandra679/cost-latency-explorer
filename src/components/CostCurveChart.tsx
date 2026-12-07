import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Benchmarks, Scenario } from '../engine/types'
import { costCurve, costs, crossoverVolume, defaultVolumes } from '../engine/calculator'

const usd = (x: number) => x.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const compact = (x: number) => Intl.NumberFormat(undefined, { notation: 'compact' }).format(x)

export default function CostCurveChart({ data, scenario }: { data: Benchmarks; scenario: Scenario }) {
  // Widen the range so the visitor's own volume and the break-even point are always on the chart.
  const breakEven = crossoverVolume(data, scenario)
  const showBreakEven = breakEven !== null && breakEven > 0
  const lo = Math.max(1e3, Math.min(1e4, scenario.volume, showBreakEven ? breakEven : 1e4))
  const hi = Math.max(1e7, scenario.volume)
  // Where the break-even marker sits across the log axis, so its label can go on the side with room.
  const along = (v: number) => (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))
  const breakEvenFraction = showBreakEven ? along(breakEven) : 0
  // Put the label on the side facing away from the "You" marker when there is room, and never past the right edge.
  const labelOnLeft = breakEvenFraction > 0.7 || (along(Math.max(scenario.volume, lo)) > breakEvenFraction && breakEvenFraction >= 0.3)
  // A centred "You" label would run over the axis numbers at either edge, so lean it inward there.
  const youFraction = along(Math.max(scenario.volume, lo))
  const youPosition = youFraction < 0.1 ? 'insideTopLeft' : youFraction > 0.9 ? 'insideTopRight' : 'top'
  const points = costCurve(data, scenario, defaultVolumes(25, lo, hi))
  const here = costs(data, scenario)
  const largeName = data.tiers.large.model
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-medium">Monthly cost vs. request volume</h2>
      <p className="mb-2 text-xs text-slate-500">
        Both axes are logarithmic so low and high volumes are readable. The dashed lines mark your volume
        {showBreakEven ? ' and the break-even volume' : ''}.
      </p>
      <p className="sr-only">
        At {scenario.volume.toLocaleString()} requests per month, always using {largeName} costs {usd(here.naive)} and routing plus caching costs{' '}
        {usd(here.routed)}.
      </p>
      <div className="h-72" role="img" aria-label="Line chart of monthly cost against request volume for the baseline and for routing plus caching">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ left: 8, right: 16, top: 24, bottom: 16 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="volume"
              scale="log"
              type="number"
              domain={[lo, hi]}
              tickFormatter={compact}
              height={52}
              label={{ value: 'Requests per month', position: 'insideBottom', offset: 0, fontSize: 12 }}
            />
            <YAxis
              scale="log"
              domain={['auto', 'auto']}
              allowDataOverflow
              tickFormatter={(v: number) => `$${compact(v)}`}
              label={{ value: 'USD per month', angle: -90, position: 'insideLeft', fontSize: 12 }}
            />
            <Tooltip formatter={(v) => usd(Number(v))} labelFormatter={(l) => `${Number(l).toLocaleString()} req/mo`} />
            <Legend verticalAlign="bottom" height={28} />
            <ReferenceLine x={scenario.volume} stroke="#0f172a" strokeDasharray="4 4" label={{ value: 'You', position: youPosition, fontSize: 11 }} />
            {showBreakEven && breakEven <= hi && (
              <ReferenceLine x={breakEven} stroke="#b45309" strokeDasharray="4 4" label={{ value: 'Break-even', position: labelOnLeft ? 'insideTopRight' : 'insideTopLeft', fontSize: 11 }} />
            )}
            <Line type="monotone" dataKey="naive" name={`Always ${largeName}`} stroke="#475569" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="routed" name="Routed + cached" stroke="#4338ca" strokeWidth={2} strokeDasharray="6 3" dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
