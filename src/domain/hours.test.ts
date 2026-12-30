import { describe, expect, it } from 'vitest'

import {
  classifyHours,
  HoursOutsideTermError,
  assertHoursWithinTerm,
  billingPeriodEnd,
  billingPeriodStart,
  billableHoursByMonth,
} from './hours'
import type { HoursEntry } from './hours'

const JANUARY = { year: 2027, month: 1 }

describe('billing period bounds — the true month window (ADR-013)', () => {
  it.each([
    [{ year: 2027, month: 1 }, '2027-01-31'],
    [{ year: 2027, month: 2 }, '2027-02-28'],
    [{ year: 2028, month: 2 }, '2028-02-29'], // leap year
    [{ year: 2027, month: 4 }, '2027-04-30'],
    [{ year: 2027, month: 12 }, '2027-12-31'],
  ])('period %j ends on %s', (period, end) => {
    expect(billingPeriodEnd(period)).toBe(end)
  })

  it('every period starts on the first of the month', () => {
    expect(billingPeriodStart(JANUARY)).toBe('2027-01-01')
  })
})

describe('assertHoursWithinTerm — entries respect the engagement term (ADR-017)', () => {
  const OPEN_TERM = { startedAt: '2027-01-04', endedAt: null }
  const CLOSED_TERM = { startedAt: '2027-01-04', endedAt: '2027-06-30' }

  it('accepts the start date, the end date, and anything between (open-ended)', () => {
    expect(() => assertHoursWithinTerm('2027-01-04', OPEN_TERM)).not.toThrow()
    expect(() => assertHoursWithinTerm('2027-03-15', OPEN_TERM)).not.toThrow()
    expect(() => assertHoursWithinTerm('2027-06-30', CLOSED_TERM)).not.toThrow()
  })

  it('refuses dates before the start with the reason', () => {
    expect(() => assertHoursWithinTerm('2027-01-02', OPEN_TERM)).toThrow(
      HoursOutsideTermError,
    )
    expect(() => assertHoursWithinTerm('2027-01-02', OPEN_TERM)).toThrow(
      /precedes the engagement start 2027-01-04/,
    )
  })

  it('refuses dates after the end with the reason', () => {
    expect(() => assertHoursWithinTerm('2027-07-01', CLOSED_TERM)).toThrow(
      HoursOutsideTermError,
    )
    expect(() => assertHoursWithinTerm('2027-07-01', CLOSED_TERM)).toThrow(
      /follows the engagement end 2027-06-30/,
    )
  })

  it('throws on invalid dates (caller bug, never skips)', () => {
    expect(() => assertHoursWithinTerm('nope', OPEN_TERM)).toThrow(
      /invalid entry date/,
    )
    expect(() =>
      assertHoursWithinTerm('2027-01-05', { startedAt: 'nope', endedAt: null }),
    ).toThrow(/invalid entry date/)
  })
})

describe('billableHoursByMonth — the draftable-period read (ADR-013)', () => {
  it('groups billable hours by month, oldest first, summing exactly', () => {
    const months = billableHoursByMonth([
      { date: '2027-01-05', hours: '8.00', kind: 'billable' },
      { date: '2027-01-06', hours: '7.5', kind: 'billable' },
      { date: '2026-12-15', hours: '4.25', kind: 'billable' },
    ])
    expect(months).toEqual([
      { year: 2026, month: 12, hours: '4.25' },
      { year: 2027, month: 1, hours: '15.50' },
    ])
  })

  it('excludes gifts — logged honestly, never billable (ADR-012)', () => {
    const months = billableHoursByMonth([
      { date: '2027-01-10', hours: '2.00', kind: 'gift' },
    ])
    expect(months).toEqual([])
  })

  it('returns nothing for no entries', () => {
    expect(billableHoursByMonth([])).toEqual([])
  })

  it('throws on non-positive hours — invalid data never skips', () => {
    expect(() =>
      billableHoursByMonth([
        { date: '2027-01-05', hours: '0.00', kind: 'billable' },
      ]),
    ).toThrow(/must be positive/)
  })
})

describe('classifyHours — ADR-012: intent stored, classification computed', () => {
  it('consumes covered hours in DATE order, not input order', () => {
    const result = classifyHours(
      [
        { date: '2027-01-15', hours: '6.00', kind: 'billable' }, // arrives second, lands after
        { date: '2027-01-05', hours: '6.00', kind: 'billable' }, // arrives first, consumes first
      ],
      { coveredHoursMo: 10 },
      JANUARY,
    )
    expect(result.entries).toEqual([
      {
        date: '2027-01-05',
        hours: '6.00',
        kind: 'billable',
        classification: 'covered',
      },
      {
        date: '2027-01-15',
        hours: '4.00',
        kind: 'billable',
        classification: 'covered',
      },
      {
        date: '2027-01-15',
        hours: '2.00',
        kind: 'billable',
        classification: 'overflow',
      },
    ])
    expect(result.coveredHours).toBe('10.00')
    expect(result.overflowHours).toBe('2.00')
    expect(result.giftHours).toBe('0.00')
    expect(result.remainingCoveredHours).toBe('0.00')
  })

  it('gifts are logged honestly, never billed, never consume covered hours', () => {
    const result = classifyHours(
      [
        { date: '2027-01-10', hours: '2.00', kind: 'gift' },
        { date: '2027-01-20', hours: '10.00', kind: 'billable' },
      ],
      { coveredHoursMo: 10 },
      JANUARY,
    )
    expect(result.entries).toEqual([
      {
        date: '2027-01-10',
        hours: '2.00',
        kind: 'gift',
        classification: 'gift',
      },
      {
        date: '2027-01-20',
        hours: '10.00',
        kind: 'billable',
        classification: 'covered',
      },
    ])
    expect(result.giftHours).toBe('2.00')
    expect(result.overflowHours).toBe('0.00')
    expect(result.remainingCoveredHours).toBe('0.00')
  })

  it('pay-as-you-go engagements (no retainer) classify everything billable as overflow', () => {
    const result = classifyHours(
      [{ date: '2027-01-06', hours: '3.50', kind: 'billable' }],
      { coveredHoursMo: null },
      JANUARY,
    )
    expect(result.entries).toEqual([
      {
        date: '2027-01-06',
        hours: '3.50',
        kind: 'billable',
        classification: 'overflow',
      },
    ])
    expect(result.coveredHours).toBe('0.00')
    expect(result.overflowHours).toBe('3.50')
  })

  it('excludes AND REPORTS entries outside the billing period — never silently dropped', () => {
    const result = classifyHours(
      [
        { date: '2027-01-10', hours: '2.00', kind: 'billable' },
        { date: '2027-02-20', hours: '5.00', kind: 'billable' }, // next period
        { date: '2026-12-31', hours: '5.00', kind: 'billable' }, // previous period
      ],
      { coveredHoursMo: 8 },
      JANUARY,
    )
    expect(result.entries).toEqual([
      {
        date: '2027-01-10',
        hours: '2.00',
        kind: 'billable',
        classification: 'covered',
      },
    ])
    expect(result.excluded).toEqual([
      { date: '2027-02-20', hours: '5.00', kind: 'billable' },
      { date: '2026-12-31', hours: '5.00', kind: 'billable' },
    ])
    expect(result.coveredHours).toBe('2.00')
    expect(result.remainingCoveredHours).toBe('6.00')
  })

  it('reports the all-excluded case: nothing in period, full covered pool untouched', () => {
    const result = classifyHours(
      [
        { date: '2027-02-01', hours: '3.00', kind: 'billable' },
        { date: '2026-12-15', hours: '4.00', kind: 'gift' },
      ],
      { coveredHoursMo: 10 },
      JANUARY,
    )
    expect(result.entries).toEqual([])
    expect(result.excluded).toEqual([
      { date: '2027-02-01', hours: '3.00', kind: 'billable' },
      { date: '2026-12-15', hours: '4.00', kind: 'gift' },
    ])
    expect(result.coveredHours).toBe('0.00')
    expect(result.overflowHours).toBe('0.00')
    expect(result.giftHours).toBe('0.00')
    expect(result.remainingCoveredHours).toBe('10.00')
  })

  it('handles a fully-covered month with no overflow', () => {
    const result = classifyHours(
      [{ date: '2027-01-08', hours: '12.00', kind: 'billable' }],
      { coveredHoursMo: 20 },
      JANUARY,
    )
    expect(result.coveredHours).toBe('12.00')
    expect(result.overflowHours).toBe('0.00')
    expect(result.remainingCoveredHours).toBe('8.00')
  })

  const invalidEntries: HoursEntry[] = [
    { date: '2027-01-08', hours: '0.00', kind: 'billable' },
    { date: '2027-01-08', hours: '-3.00', kind: 'billable' },
    { date: '2027-01-08', hours: 'abc', kind: 'billable' },
    { date: '20270108', hours: '2.00', kind: 'billable' },
    { date: '2027-13-01', hours: '2.00', kind: 'billable' },
  ]
  it.each(invalidEntries)('rejects invalid entry %j', (entry) => {
    expect(() =>
      classifyHours([entry], { coveredHoursMo: 10 }, JANUARY),
    ).toThrow()
  })

  it('rejects invalid periods and terms', () => {
    const entry: HoursEntry = {
      date: '2027-01-08',
      hours: '2.00',
      kind: 'billable',
    }
    expect(() =>
      classifyHours([entry], { coveredHoursMo: 10 }, { year: 2027, month: 13 }),
    ).toThrow(/billing period/)
    expect(() =>
      classifyHours([entry], { coveredHoursMo: -5 }, JANUARY),
    ).toThrow(/covered hours/)
    expect(() =>
      classifyHours([entry], { coveredHoursMo: 10.5 }, JANUARY),
    ).toThrow(/covered hours/)
  })
})
