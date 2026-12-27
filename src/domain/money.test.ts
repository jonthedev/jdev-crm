import { describe, expect, it } from 'vitest'

import {
  applyRateBp,
  formatMoney,
  parseMoney,
  roundDivHalfAwayFromZero,
  sumMoney,
} from './money'

describe('parseMoney', () => {
  it.each([
    ['0', 0],
    ['0.00', 0],
    ['1.5', 150],
    ['21.00', 2100],
    ['999999999999.99', 99999999999999],
    ['-1.25', -125],
    ['-0.01', -1],
  ])('parses %s → %d cents', (value, expected) => {
    expect(parseMoney(value)).toBe(expected)
  })

  it.each([
    [''],
    ['1,25'],
    ['1.234'],
    ['.5'],
    ['1.'],
    ['abc'],
    ['1.2.3'],
    ['--1.00'],
    ['1e3'],
  ])('rejects %s', (value) => {
    expect(() => parseMoney(value)).toThrow(/invalid money value/)
  })
})

describe('formatMoney', () => {
  it.each([
    [0, '0.00'],
    [150, '1.50'],
    [1, '0.01'],
    [-125, '-1.25'],
    [-1, '-0.01'],
    [99999999999999, '999999999999.99'],
  ])('formats %d cents → %s', (cents, expected) => {
    expect(formatMoney(cents)).toBe(expected)
  })

  it('round-trips through parse', () => {
    for (const cents of [0, 1, -1, 150, -125, 99999999999999]) {
      expect(parseMoney(formatMoney(cents))).toBe(cents)
    }
  })
})

describe('sumMoney', () => {
  it('sums exactly', () => {
    expect(sumMoney([100, 250, -50])).toBe(300)
  })

  it('rejects unsafe operands and results', () => {
    expect(() => sumMoney([Number.MAX_SAFE_INTEGER + 1])).toThrow(
      /safe integer/,
    )
    expect(() => sumMoney([Number.MAX_SAFE_INTEGER, 1])).toThrow(/safe integer/)
  })
})

describe('roundDivHalfAwayFromZero — THE rounding mode, table-tested', () => {
  it.each([
    [5n, 10n, 1n], // exact half → away from zero
    [-5n, 10n, -1n], // exact half, negative → away from zero
    [4n, 10n, 0n],
    [-4n, 10n, 0n],
    [15n, 10n, 2n],
    [25n, 10n, 3n],
    [-25n, 10n, -3n],
    [105000n, 10000n, 11n], // 10.5 in basis-point division → 11
    [-105000n, 10000n, -11n], // credit-month symmetric
    [0n, 10000n, 0n],
  ])('%d / %d → %d', (numerator, denominator, expected) => {
    expect(roundDivHalfAwayFromZero(numerator, denominator)).toBe(expected)
  })

  it('rejects division by zero', () => {
    expect(() => roundDivHalfAwayFromZero(1n, 0n)).toThrow(/division by zero/)
  })
})

describe('applyRateBp — subtotal cents × basis points', () => {
  it.each([
    [100000, 2100, 21000], // 1000.00 × 21% → 210.00
    [50, 2100, 11], // 0.50 × 21% → 0.105 → 0.11 (half away)
    [-50, 2100, -11], // credit month, symmetric
    [49, 2100, 10], // 0.49 × 21% → 0.1029 → 0.10
    [100000, 0, 0], // 0% (reverse charge / export)
    [100000, 900, 9000], // 1000.00 × 9% → 90.00
  ])('%d cents × %d bp → %d cents', (cents, rateBp, expected) => {
    expect(applyRateBp(cents, rateBp)).toBe(expected)
  })

  it('stays exact at book-scale magnitudes where float × float would drift', () => {
    // 999,999,999,999.99 × 21% = 209,999,999,999.9979 → rounds up (half away) → 210,000,000,000.00
    expect(applyRateBp(99999999999999, 2100)).toBe(21000000000000)
  })
})
