import { useEffect, useMemo, useState } from 'react'
import type { Benchmarks, Scenario } from './engine/types'
import { latency } from './engine/calculator'
import { parseScenario, serializeScenario } from './engine/urlState'
import ControlPanel from './components/ControlPanel'
import CrossoverBanner from './components/CrossoverBanner'
import CostBreakdown from './components/CostBreakdown'
import CostCurveChart from './components/CostCurveChart'
import LatencyDistChart from './components/LatencyDistChart'
import MethodologyDrawer from './components/MethodologyDrawer'

export default function App() {
  const [data, setData] = useState<Benchmarks | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scenario, setScenario] = useState<Scenario>(() => parseScenario(window.location.search))

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/benchmarks.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e: Error) => setError(e.message))
  }, [])

  // Keep the URL in sync so any scenario is a shareable link.
  useEffect(() => {
    const next = `${window.location.pathname}?${serializeScenario(scenario)}`
    window.history.replaceState(null, '', next)
  }, [scenario])

  useEffect(() => {
    const onPop = () => setScenario(parseScenario(window.location.search))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Latency is a 20,000-draw simulation: compute it once per scenario and share it.
  const lat = useMemo(() => (data ? latency(data, scenario) : null), [data, scenario])

  if (error) return <p className="p-6 text-red-700">Could not load benchmark data: {error}</p>
  if (!data || !lat) return <p className="p-6 text-slate-600">Loading benchmark data...</p>

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4 text-slate-900">
      <header>
        <h1 className="text-2xl font-semibold">Routing and semantic caching: a cost and latency explorer</h1>
        <p className="text-slate-600">
          Real prices and a latency snapshot of two OpenAI models ({data.tiers.small.model} and {data.tiers.large.model}), combined with your
          own traffic assumptions. It estimates; it does not predict your bill.
        </p>
      </header>
      {data.meta.placeholder && (
        <p role="alert" className="rounded border border-amber-400 bg-amber-50 p-3 text-sm">
          Demo data: these numbers are placeholders, not real measurements. Run the benchmarker to replace them.
        </p>
      )}
      <CrossoverBanner data={data} scenario={scenario} lat={lat} />
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <ControlPanel scenario={scenario} onChange={setScenario} hasPromptSplit={!!data.ttftByBucket} />
        <div className="space-y-4">
          <CostCurveChart data={data} scenario={scenario} />
          <CostBreakdown data={data} scenario={scenario} />
          <LatencyDistChart data={data} lat={lat} />
        </div>
      </div>
      <MethodologyDrawer data={data} />
    </main>
  )
}
