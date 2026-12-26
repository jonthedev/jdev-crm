import { describe, expect, it } from 'vitest'

import { multiplyMoney } from './money'

describe('multiplyMoney — hours × rate in exact cents', () => {
  it.each([
    [600, 8500, 51000], // 6.00h × 85.00 → 510.00
    [125, 3850, 4813], // 1.25h × 38.50 = 48.125 → 48.13 (half away)
    [100, 100, 100], // 1.00 × 1.00 → 1.00
    [1, 1, 0], // 0.01 × 0.01 = 0.0001 → 0.00 (sub-half-cent truncates toward zero)
    [-200, 8500, -17000], // negatives multiply symmetrically
    [0, 8500, 0],
  ])('%d × %d → %d cents', (a, b, expected) => {
    expect(multiplyMoney(a, b)).toBe(expected)
  })

  it('rejects unsafe operands', () => {
    expect(() => multiplyMoney(Number.MAX_SAFE_INTEGER + 1, 100)).toThrow(
      /safe integer/,
    )
  })
})
