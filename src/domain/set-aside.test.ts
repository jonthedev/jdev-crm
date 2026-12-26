import { describe, expect, it } from 'vitest'

import { DEFAULT_SET_ASIDE_PCT, setAside } from './set-aside'

describe('setAside — configurable approximation, default 40', () => {
  it('defaults to 40%', () => {
    expect(DEFAULT_SET_ASIDE_PCT).toBe(40)
    expect(setAside('2500.00')).toBe('1000.00')
  })

  it.each([
    ['2500.00', 40, '1000.00'],
    ['2500.00', 0, '0.00'],
    ['2500.00', 100, '2500.00'],
    ['2500.00', 50, '1250.00'],
    ['0.05', 40, '0.02'],
    ['0.49', 40, '0.20'], // 49 × 4000bp = 19.6 → 20 (half away)
    ['-2500.00', 40, '-1000.00'], // credit months set aside symmetrically
    ['1000.00', 37, '370.00'],
  ])('setAside(%s, %d) → %s', (total, pct, expected) => {
    expect(setAside(total, pct)).toBe(expected)
  })

  it('rejects percentages outside 0–100 or non-integers', () => {
    expect(() => setAside('100.00', -1)).toThrow(/percentage/)
    expect(() => setAside('100.00', 101)).toThrow(/percentage/)
    expect(() => setAside('100.00', 12.5)).toThrow(/percentage/)
  })
})
