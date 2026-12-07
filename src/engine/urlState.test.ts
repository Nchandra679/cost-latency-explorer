import { describe, expect, it } from 'vitest'
import { DEFAULT_SCENARIO, parseScenario, serializeScenario } from './urlState'
import { PRESETS } from './presets'

describe('urlState', () => {
  it('round-trips every preset', () => {
    for (const p of PRESETS) {
      expect(parseScenario(serializeScenario(p.scenario))).toEqual(p.scenario)
    }
  })
  it('uses defaults for an empty query', () => {
    expect(parseScenario('')).toEqual(DEFAULT_SCENARIO)
  })
  it('falls back to defaults on garbage values', () => {
    expect(parseScenario('?vol=abc&cache=&split=NaN')).toEqual(DEFAULT_SCENARIO)
  })
  it('clamps out-of-range values', () => {
    const s = parseScenario('?cache=500&split=-20&in=0&vol=-5')
    expect(s.cacheHit).toBe(1)
    expect(s.smallShare).toBe(0)
    expect(s.inputTokens).toBe(1)
    expect(s.volume).toBe(0)
  })
  it('round-trips the prompt length and omits it when all', () => {
    const s = { ...DEFAULT_SCENARIO, promptLen: 'long' as const }
    expect(serializeScenario(s)).toContain('len=long')
    expect(parseScenario(serializeScenario(s))).toEqual(s)
    expect(serializeScenario(DEFAULT_SCENARIO)).not.toContain('len=')
  })
  it('ignores an invalid prompt length', () => {
    expect(parseScenario('?len=huge')).toEqual(DEFAULT_SCENARIO)
  })
})
