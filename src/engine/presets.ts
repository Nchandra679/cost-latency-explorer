import type { Scenario } from './types'

export interface Preset {
  id: string
  label: string
  description: string
  scenario: Scenario
}

export const PRESETS: Preset[] = [
  {
    id: 'startup-mvp',
    label: 'Early Startup MVP',
    description: 'Low volume, short prompts, little repetition.',
    scenario: { volume: 50_000, inputTokens: 300, outputTokens: 200, cacheHit: 0.1, smallShare: 0.5, failRate: 0.1 },
  },
  {
    id: 'rag-support',
    label: 'High-Volume RAG Support',
    description: 'Many repeated questions over long retrieved context.',
    scenario: { volume: 5_000_000, inputTokens: 3000, outputTokens: 300, cacheHit: 0.45, smallShare: 0.7, failRate: 0.08 },
  },
  {
    id: 'agentic',
    label: 'Complex Agentic Workflow',
    description: 'Long outputs, low cache reuse, frequent small-model failures.',
    scenario: { volume: 800_000, inputTokens: 6000, outputTokens: 1500, cacheHit: 0.05, smallShare: 0.4, failRate: 0.25 },
  },
]
