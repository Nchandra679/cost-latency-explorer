import type { Scenario } from './types'

export interface Preset {
  id: string
  label: string
  /** What the traffic looks like, and why these numbers. Shown after the preset is picked. */
  description: string
  scenario: Scenario
}

/**
 * Every preset is illustrative: volume, token counts, cache hit rate, routing split and escalation rate are
 * assumptions, not measurements. The set deliberately includes cases where routing barely helps or loses,
 * so the page does not only show flattering scenarios.
 */
export const PRESETS: Preset[] = [
  {
    id: 'startup-mvp',
    label: 'Early Startup MVP',
    description: 'Low volume, short prompts, little repetition. The fixed cache cost eats much of the saving.',
    scenario: { volume: 50_000, inputTokens: 300, outputTokens: 200, cacheHit: 0.1, smallShare: 0.5, failRate: 0.1 },
  },
  {
    id: 'rag-support',
    label: 'High-Volume RAG Support',
    description:
      'Repeated questions over long retrieved context. A 20% hit rate is deliberately modest: the cache test set could not label long-prompt hits reliably, so a high rate here would be a guess.',
    scenario: { volume: 5_000_000, inputTokens: 3000, outputTokens: 300, cacheHit: 0.2, smallShare: 0.7, failRate: 0.08 },
  },
  {
    id: 'agentic',
    label: 'Complex Agentic Workflow',
    description: 'Long outputs, little cache reuse, and a quarter of small-model answers rejected and re-run on the large model.',
    scenario: { volume: 800_000, inputTokens: 6000, outputTokens: 1500, cacheHit: 0.05, smallShare: 0.4, failRate: 0.25 },
  },
  {
    id: 'cache-hostile',
    label: 'Cache-hostile traffic',
    description: 'Every request is unique (no cache hits), only 30% is easy enough for the small model, and half of those escalate.',
    scenario: { volume: 500_000, inputTokens: 800, outputTokens: 300, cacheHit: 0, smallShare: 0.3, failRate: 0.5 },
  },
  {
    id: 'low-volume',
    label: 'Low volume',
    description: 'At 10,000 requests a month the model bill is smaller than the fixed hosting cost, so routing and caching cost more than they save.',
    scenario: { volume: 10_000, inputTokens: 500, outputTokens: 200, cacheHit: 0.1, smallShare: 0.6, failRate: 0.1 },
  },
  {
    id: 'escalation-heavy',
    label: 'Escalation-heavy',
    description:
      'No cache, 90% routed to the small model, but half of its answers are rejected and re-run on the large model. Cost still falls, yet the median gets slower than always using the large model, because those requests pay for both calls.',
    scenario: { volume: 1_000_000, inputTokens: 800, outputTokens: 300, cacheHit: 0, smallShare: 0.9, failRate: 0.5 },
  },
]

const same = (a: Scenario, b: Scenario) =>
  a.volume === b.volume &&
  a.inputTokens === b.inputTokens &&
  a.outputTokens === b.outputTokens &&
  Math.abs(a.cacheHit - b.cacheHit) < 1e-9 &&
  Math.abs(a.smallShare - b.smallShare) < 1e-9 &&
  Math.abs(a.failRate - b.failRate) < 1e-9

/** The preset whose numbers match the scenario exactly, ignoring the prompt-length view. */
export function activePreset(s: Scenario): Preset | undefined {
  return PRESETS.find((p) => same(p.scenario, s))
}
