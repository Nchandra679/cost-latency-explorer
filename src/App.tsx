import { useEffect, useState } from 'react'
import type { Benchmarks, Scenario } from './engine/types'
import { parseScenario, serializeScenario } from './engine/urlState'
import ControlPanel from './components/ControlPanel'
import CrossoverBanner from './components/CrossoverBanner'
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

  if (error) return <p className="p-6 text-red-700">Could not load benchmark data: {error}</p>
  if (!data) return <p className="p-6 text-slate-600">Loading benchmark data...</p>

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4 text-slate-900">
      <header>
        <h1 className="text-2xl font-semibold">LLM Routing and Semantic Caching: Cost and Latency Explorer</h1>
        <p className="text-slate-600">Move the sliders to find where routing and caching start to pay off.</p>
      </header>
      {data.meta.placeholder && (
        <p role="alert" className="rounded border border-amber-400 bg-amber-50 p-3 text-sm">
          Demo data: these numbers are placeholders, not real measurements. Run the benchmarker to replace them.
        </p>
      )}
      <CrossoverBanner data={data} scenario={scenario} />
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <ControlPanel scenario={scenario} onChange={setScenario} hasPromptSplit={!!data.ttftByBucket} />
        <div className="space-y-4">
          <CostCurveChart data={data} scenario={scenario} />
          <LatencyDistChart data={data} scenario={scenario} />
        </div>
      </div>
      <MethodologyDrawer data={data} />
    </main>
  )
}
