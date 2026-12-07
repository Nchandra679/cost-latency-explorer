import type { PromptLen, Scenario } from '../engine/types'
import { activePreset, PRESETS } from '../engine/presets'
import { MEASURED_MAX_INPUT_TOKENS, MEASURED_MAX_OUTPUT_TOKENS } from '../engine/measured'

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

type Source = 'yours' | 'assumed'

const TAGS: Record<Source, { text: string; cls: string }> = {
  yours: { text: 'your traffic', cls: 'bg-slate-100 text-slate-700' },
  assumed: { text: 'assumed', cls: 'bg-amber-100 text-amber-900' },
}

interface SliderProps {
  label: string
  source: Source
  value: number
  min: number
  max: number
  step: number
  display: string
  hint?: string
  warn?: string
  onChange: (v: number) => void
}

function Slider({ label, source, value, min, max, step, display, hint, warn, onChange }: SliderProps) {
  const tag = TAGS[source]
  return (
    <label className="block">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-slate-700">
          {label} <span className={`ml-1 rounded px-1.5 py-0.5 text-[11px] ${tag.cls}`}>{tag.text}</span>
        </span>
        <span className="font-mono text-slate-900">{display}</span>
      </div>
      <input
        type="range"
        className="w-full accent-indigo-700"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={display}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      {warn && <span className="block text-xs text-amber-800">{warn}</span>}
    </label>
  )
}

const pct = (x: number) => `${Math.round(x * 100)}%`

export default function ControlPanel({ scenario: s, onChange, hasPromptSplit }: Props) {
  const set = (patch: Partial<Scenario>) => onChange({ ...s, ...patch })
  // Volume slider is log-scaled: 10^3 .. 10^8 requests per month.
  const volLog = Math.log10(Math.max(1000, s.volume))
  const active = activePreset(s)
  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Example scenarios">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={active?.id === p.id}
              onClick={() => onChange({ ...p.scenario, promptLen: s.promptLen })}
              className={`rounded-full border px-3 py-1 text-sm ${
                active?.id === p.id
                  ? 'border-indigo-700 bg-indigo-700 text-white'
                  : 'border-indigo-300 text-indigo-800 hover:bg-indigo-50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-600">
          {active ? `${active.description} ` : 'Pick an example or move the sliders. '}
          Examples are illustrative, not measured.
        </p>
      </div>
      <p className="text-xs text-slate-500">
        Prices and latency come from measurements. Sliders tagged <span className="rounded bg-amber-100 px-1 text-amber-900">assumed</span> are
        guesses you should replace with your own.
      </p>
      <Slider
        label="Requests / month"
        source="yours"
        value={volLog}
        min={3}
        max={8}
        step={0.05}
        display={Math.round(10 ** volLog).toLocaleString()}
        onChange={(v) => set({ volume: Math.round(10 ** v) })}
      />
      <Slider
        label="Input tokens / request"
        source="yours"
        value={s.inputTokens}
        min={50}
        max={20000}
        step={50}
        display={s.inputTokens.toLocaleString()}
        warn={
          s.inputTokens > MEASURED_MAX_INPUT_TOKENS
            ? `Beyond the ~${MEASURED_MAX_INPUT_TOKENS.toLocaleString()} input tokens measured: cost is exact, latency is extrapolated.`
            : undefined
        }
        onChange={(v) => set({ inputTokens: v })}
      />
      <Slider
        label="Output tokens / request"
        source="yours"
        value={s.outputTokens}
        min={20}
        max={4000}
        step={20}
        display={s.outputTokens.toLocaleString()}
        warn={
          s.outputTokens > MEASURED_MAX_OUTPUT_TOKENS
            ? `Beyond the ${MEASURED_MAX_OUTPUT_TOKENS} output tokens measured: cost is exact, latency is extrapolated.`
            : undefined
        }
        onChange={(v) => set({ outputTokens: v })}
      />
      <Slider
        label="Semantic cache hit rate"
        source="assumed"
        value={s.cacheHit}
        min={0}
        max={1}
        step={0.01}
        display={pct(s.cacheHit)}
        hint="How often a new request matches a cached answer. Depends entirely on your traffic."
        onChange={(v) => set({ cacheHit: v })}
      />
      <Slider
        label="Routed to small model"
        source="yours"
        value={s.smallShare}
        min={0}
        max={1}
        step={0.01}
        display={pct(s.smallShare)}
        hint="Share of cache misses you send to the small model first."
        onChange={(v) => set({ smallShare: v })}
      />
      <Slider
        label="Escalation rate to large model"
        source="assumed"
        value={s.failRate}
        min={0}
        max={1}
        step={0.01}
        display={pct(s.failRate)}
        hint="Share of small-model answers rejected and re-run on the large model. Answer quality was not measured."
        onChange={(v) => set({ failRate: v })}
      />
      {hasPromptSplit && (
        <fieldset>
          <legend className="text-sm text-slate-700">Prompt length (latency only)</legend>
          <div className="mt-1 flex gap-1">
            {LEN_OPTIONS.map((o) => (
              <label key={o.value} className="cursor-pointer">
                <input
                  type="radio"
                  name="prompt-length"
                  className="peer sr-only"
                  checked={(s.promptLen ?? 'all') === o.value}
                  onChange={() => set({ promptLen: o.value })}
                />
                <span className="inline-block rounded border border-slate-300 px-2 py-1 text-sm text-slate-700 hover:bg-slate-50 peer-checked:border-indigo-700 peer-checked:bg-indigo-700 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 peer-focus-visible:ring-offset-1">
                  {o.label}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">Time to first token barely changes with prompt length in this data.</p>
        </fieldset>
      )}
    </section>
  )
}
