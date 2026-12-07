import { describe, expect, it } from 'vitest'
import raw from '../../public/data/benchmarks.json'
import methodology from '../../docs/methodology.md?raw'
import { costs, crossoverVolume, latency } from './calculator'
import { DEFAULT_SCENARIO } from './urlState'
import type { Benchmarks } from './types'

const data = raw as unknown as Benchmarks

const usd2 = (x: number) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const int = (x: number) => Math.round(x).toLocaleString('en-US')

/**
 * docs/methodology.md walks through the default scenario with real numbers. If prices, the dataset or the
 * model change, these assertions fail and name the figure to update, so the documentation cannot drift silently.
 */
describe('docs/methodology.md worked example', () => {
  const c = costs(data, DEFAULT_SCENARIO)
  const l = latency(data, DEFAULT_SCENARIO)
  const vol = crossoverVolume(data, DEFAULT_SCENARIO)!

  it('uses the default scenario', () => {
    expect(DEFAULT_SCENARIO).toMatchObject({ volume: 1_000_000, inputTokens: 800, outputTokens: 300, cacheHit: 0.3, smallShare: 0.6, failRate: 0.1 })
  })
  it('states the current cost figures', () => {
    expect(methodology).toContain(usd2(c.naive))
    expect(methodology).toContain(usd2(c.routed))
    expect(methodology).toContain(usd2(c.savings))
    expect(methodology).toContain(`${int(Math.ceil(vol))} requests`)
  })
  it('states the current latency figures', () => {
    for (const k of ['p50', 'p95', 'p99'] as const) {
      expect(methodology, `naive ${k}`).toContain(`${int(l.naive[k])} ms`)
      expect(methodology, `routed ${k}`).toContain(`${int(l.routed[k])} ms`)
    }
  })
})
