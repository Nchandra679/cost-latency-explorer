import { describe, expect, it } from 'vitest'
import raw from '../../public/data/benchmarks.json'
import { costs, latency } from './calculator'
import { activePreset, PRESETS } from './presets'
import { serializeScenario } from './urlState'
import type { Benchmarks } from './types'

const data = raw as unknown as Benchmarks

describe('presets', () => {
  it('have unique ids and a description', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length)
    for (const p of PRESETS) expect(p.description.length).toBeGreaterThan(20)
  })
  it('include scenarios where routing and caching lose money or give no latency gain', () => {
    const results = PRESETS.map((p) => ({ id: p.id, c: costs(data, p.scenario), l: latency(data, p.scenario) }))
    const losesMoney = results.filter((r) => r.c.savings <= 0).map((r) => r.id)
    expect(losesMoney).toContain('low-volume')
    const slowerAtMedian = results.filter((r) => r.l.routed.p50 >= r.l.naive.p50).map((r) => r.id)
    expect(slowerAtMedian.length).toBeGreaterThan(0)
  })
  it('finds the active preset only on an exact match', () => {
    const p = PRESETS[1]
    expect(activePreset(p.scenario)?.id).toBe(p.id)
    expect(activePreset({ ...p.scenario, promptLen: 'long' })?.id).toBe(p.id)
    expect(activePreset({ ...p.scenario, volume: p.scenario.volume + 1 })).toBeUndefined()
  })
  it('each preset is a shareable URL', () => {
    for (const p of PRESETS) expect(serializeScenario(p.scenario)).toContain(`vol=${p.scenario.volume}`)
  })
  it('escalation-heavy is cheaper but slower at the median', () => {
    const p = PRESETS.find((x) => x.id === 'escalation-heavy')!
    expect(costs(data, p.scenario).savings).toBeGreaterThan(0)
    const l = latency(data, p.scenario)
    expect(l.routed.p50).toBeGreaterThan(l.naive.p50)
  })
})
