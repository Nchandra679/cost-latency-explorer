import type { PromptLen, Scenario } from '../engine/types'
import { PRESETS } from '../engine/presets'

interface Props {
  scenario: Scenario
  onChange: (s: Scenario) => void
  /** Show the prompt-length selector (only when the dataset has a TTFT split). */
  hasPromptSplit?: boolean
}

const LEN_OPTIONS: { value: PromptLen; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'long', label: 'Long' },
]

interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  onChange: (v: number) => void
}

function Slider({ label, value, min, max, step, display, onChange }: SliderProps) {
  return (
    <label className="block">
      <div className="flex justify-between text-sm">
        <span className="text-slate-600">{label}</span>
        <span className="font-mono text-slate-900">{display}</span>
      </div>
      <input
        type="range"
        className="w-full accent-indigo-600"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

const pct = (x: number) => `${Math.round(x * 100)}%`

export default function ControlPanel({ scenario: s, onChange, hasPromptSplit }: Props) {
  const set = (patch: Partial<Scenario>) => onChange({ ...s, ...patch })
  // Volume slider is log-scaled: 10^3 .. 10^8 requests per month.
  const volLog = Math.log10(Math.max(1000, s.volume))
  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            title={p.description}
            onClick={() => onChange({ ...p.scenario, promptLen: s.promptLen })}
            className="rounded-full border border-indigo-200 px-3 py-1 text-sm text-indigo-700 hover:bg-indigo-50"
          >
            {p.label}
          </button>
        ))}
      </div>
      <Slider label="Requests / month" value={volLog} min={3} max={8} step={0.05}
        display={Math.round(10 ** volLog).toLocaleString()} onChange={(v) => set({ volume: Math.round(10 ** v) })} />
      <Slider label="Input tokens / request" value={s.inputTokens} min={50} max={20000} step={50}
        display={s.inputTokens.toLocaleString()} onChange={(v) => set({ inputTokens: v })} />
      <Slider label="Output tokens / request" value={s.outputTokens} min={20} max={4000} step={20}
        display={s.outputTokens.toLocaleString()} onChange={(v) => set({ outputTokens: v })} />
      <Slider label="Semantic cache hit rate" value={s.cacheHit} min={0} max={1} step={0.01}
        display={pct(s.cacheHit)} onChange={(v) => set({ cacheHit: v })} />
      <Slider label="Routed to small model" value={s.smallShare} min={0} max={1} step={0.01}
        display={pct(s.smallShare)} onChange={(v) => set({ smallShare: v })} />
      <Slider label="Small-model failure / retry rate" value={s.failRate} min={0} max={1} step={0.01}
        display={pct(s.failRate)} onChange={(v) => set({ failRate: v })} />
      {hasPromptSplit && (
        <fieldset>
          <legend className="text-sm text-slate-600">Prompt length (latency only)</legend>
          <div className="mt-1 flex gap-1" role="radiogroup" aria-label="Prompt length for latency">
            {LEN_OPTIONS.map((o) => {
              const active = (s.promptLen ?? 'all') === o.value
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => set({ promptLen: o.value })}
                  className={`rounded border px-2 py-1 text-sm ${
                    active ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        </fieldset>
      )}
    </section>
  )
}
