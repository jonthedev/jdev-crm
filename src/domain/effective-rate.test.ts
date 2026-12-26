import { describe, expect, it } from 'vitest'

import {
  effectiveRateWarning,
  ZZP_PRESUMPTION_THRESHOLD_2027,
} from './effective-rate'

describe('effectiveRateWarning — ADR-017: the ZZP presumption guard', () => {
  it('2027 threshold is rules-as-data at €38/hr', () => {
    expect(ZZP_PRESUMPTION_THRESHOLD_2027).toBe(38)
  })

  it.each([
    // [retainer, covered hours, threshold, effectiveRate, belowThreshold]
    ['2500.00', 60, 38, '41.67', false],
    ['1500.00', 50, 38, '30.00', true],
    ['1000.00', 25, 38, '40.00', false],
    ['1900.00', 50, 38, '38.00', false], // exactly at the threshold is NOT below it
    ['1899.99', 50, 38, '38.00', true], // one cent under the terms, flags — exact integer compare
    ['2000.00', 50, 45, '40.00', true], // threshold is a parameter
  ])(
    '%s over %d h at %d €/h → %s, below=%s',
    (retainer, hours, threshold, rate, below) => {
      expect(effectiveRateWarning(retainer, hours, threshold)).toEqual({
        effectiveRate: rate,
        belowThreshold: below,
      })
    },
  )

  it('pay-as-you-go engagements (nulls) are not evaluable and never warn', () => {
    expect(effectiveRateWarning(null, 60)).toEqual({
      effectiveRate: null,
      belowThreshold: false,
    })
    expect(effectiveRateWarning('2500.00', null)).toEqual({
      effectiveRate: null,
      belowThreshold: false,
    })
    expect(effectiveRateWarning(null, null)).toEqual({
      effectiveRate: null,
      belowThreshold: false,
    })
  })

  it('rejects invalid terms and thresholds', () => {
    expect(() => effectiveRateWarning('2500.00', 0)).toThrow(/covered hours/)
    expect(() => effectiveRateWarning('2500.00', -4)).toThrow(/covered hours/)
    expect(() => effectiveRateWarning('2500.00', 12.5)).toThrow(/covered hours/)
    expect(() => effectiveRateWarning('2500.00', 60, -1)).toThrow(/threshold/)
  })

  it('uses the exact integer comparison, immune to display rounding', () => {
    // effective rate displays as 30.00 but the raw terms sit just below 30 → still flags
    expect(effectiveRateWarning('1499.99', 50, 30).belowThreshold).toBe(true)
    expect(effectiveRateWarning('1500.00', 50, 30).belowThreshold).toBe(false)
  })
})
