import type { PromptLen, Scenario } from './types'

export const DEFAULT_SCENARIO: Scenario = {
  volume: 1_000_000,
  inputTokens: 800,
  outputTokens: 300,
  cacheHit: 0.3,
  smallShare: 0.6,
  failRate: 0.1,
}

const LENS: PromptLen[] = ['all', 'short', 'medium', 'long']

const num = (v: string | null, fallback: number, min: number, max: number) => {
  if (v === null || v.trim() === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** Parse ?vol=&in=&out=&cache=&split=&fail= (rates are 0-100 percent). Invalid values fall back to defaults. */
export function parseScenario(search: string, base: Scenario = DEFAULT_SCENARIO): Scenario {
  const q = new URLSearchParams(search)
  const len = LENS.includes(q.get('len') as PromptLen) ? (q.get('len') as PromptLen) : (base.promptLen ?? 'all')
  return {
    volume: Math.round(num(q.get('vol'), base.volume, 0, 1e9)),
    inputTokens: Math.round(num(q.get('in'), base.inputTokens, 1, 200_000)),
    outputTokens: Math.round(num(q.get('out'), base.outputTokens, 1, 200_000)),
    cacheHit: num(q.get('cache'), base.cacheHit * 100, 0, 100) / 100,
    smallShare: num(q.get('split'), base.smallShare * 100, 0, 100) / 100,
    failRate: num(q.get('fail'), base.failRate * 100, 0, 100) / 100,
    ...(len !== 'all' ? { promptLen: len } : {}),
  }
}

export function serializeScenario(s: Scenario): string {
  const q = new URLSearchParams({
    vol: String(Math.round(s.volume)),
    in: String(Math.round(s.inputTokens)),
    out: String(Math.round(s.outputTokens)),
    cache: String(Math.round(s.cacheHit * 100)),
    split: String(Math.round(s.smallShare * 100)),
    fail: String(Math.round(s.failRate * 100)),
  })
  if (s.promptLen && s.promptLen !== 'all') q.set('len', s.promptLen)
  return q.toString()
}
