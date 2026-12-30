import { describe, expect, it } from 'vitest'

import { checkDayCap, prospectiveWeek, weekBounds } from './day-cap'

// A synthetic Mon–Sun week: 2027-01-04 (Mon) … 2027-01-10 (Sun).
const MON = '2027-01-04'
const TUE = '2027-01-05'
const WED = '2027-01-06'
const THU = '2027-01-07'

describe('checkDayCap — ADR-014: client-level, Mon–Sun, across engagements', () => {
  it.each([
    [
      [
        { date: MON, hours: '4.00' },
        { date: TUE, hours: '2.00' },
      ],
      3,
      'ok',
      2,
    ],
    [
      [
        { date: MON, hours: '4.00' },
        { date: TUE, hours: '2.00' },
        { date: WED, hours: '6.00' },
      ],
      3,
      'warn',
      3,
    ],
    [
      [
        { date: MON, hours: '4.00' },
        { date: TUE, hours: '2.00' },
        { date: WED, hours: '6.00' },
        { date: THU, hours: '1.00' },
      ],
      3,
      'reject',
      4,
    ],
    [[], 3, 'ok', 0],
    [[{ date: MON, hours: '9.50' }], 0, 'reject', 1],
  ])(
    'week %j with cap %d → %s (%d client-days)',
    (week, cap, status, clientDays) => {
      const result = checkDayCap(week, cap)
      expect(result.status).toBe(status)
      expect(result.clientDays).toBe(clientDays)
    },
  )

  it('counts distinct dates, not entries — two engagements on one day are ONE client-day', () => {
    const result = checkDayCap(
      [
        { date: MON, hours: '4.00' },
        { date: MON, hours: '2.00' }, // same day, different engagement entry
        { date: TUE, hours: '3.00' },
        { date: WED, hours: '3.00' },
      ],
      3,
    )
    expect(result.clientDays).toBe(3)
    expect(result.status).toBe('warn')
    expect(result.workedDates).toEqual([MON, TUE, WED])
    expect(result.weekStart).toBe(MON)
  })

  it('rejects weeks that span Monday–Sunday boundaries (caller bug, not a cap breach)', () => {
    const entry = { date: '2027-01-11', hours: '2.00' } // the NEXT Monday
    expect(() => checkDayCap([{ date: MON, hours: '2.00' }, entry], 3)).toThrow(
      /multiple weeks/,
    )
  })

  it('rejects non-positive hours — invalid data throws, never skips (stage-2 review fold-in)', () => {
    expect(() => checkDayCap([{ date: MON, hours: '0.00' }], 3)).toThrow(
      /must be positive/,
    )
    expect(() => checkDayCap([{ date: MON, hours: '-2.00' }], 3)).toThrow(
      /must be positive/,
    )
  })

  it('rejects invalid caps and dates', () => {
    expect(() => checkDayCap([{ date: MON, hours: '2.00' }], -1)).toThrow(
      /day cap/,
    )
    expect(() => checkDayCap([{ date: MON, hours: '2.00' }], 1.5)).toThrow(
      /day cap/,
    )
    expect(() => checkDayCap([{ date: 'nope', hours: '2.00' }], 3)).toThrow(
      /invalid work date/,
    )
  })
})

describe('weekBounds — the Mon–Sun week containing a date', () => {
  it('returns Monday through Sunday, whichever weekday the date is', () => {
    expect(weekBounds(MON)).toEqual({ start: MON, end: '2027-01-10' })
    expect(weekBounds(WED)).toEqual({ start: MON, end: '2027-01-10' })
    expect(weekBounds('2027-01-10')).toEqual({
      start: MON,
      end: '2027-01-10',
    }) // Sunday closes its own week
  })

  it('handles weeks that span month boundaries', () => {
    // 2027-03-29 (Mon) … 2027-04-04 (Sun)
    expect(weekBounds('2027-03-31')).toEqual({
      start: '2027-03-29',
      end: '2027-04-04',
    })
    expect(weekBounds('2027-04-01')).toEqual({
      start: '2027-03-29',
      end: '2027-04-04',
    })
  })

  it('throws on invalid dates (caller bug, never skips)', () => {
    expect(() => weekBounds('nope')).toThrow(/invalid work date/)
  })
})

describe('prospectiveWeek — the wired check at hours entry (ADR-014)', () => {
  it('keeps only the entry’s week and adds the entry', () => {
    const week = prospectiveWeek(
      [
        { date: MON, hours: '4.00' },
        { date: '2027-01-03', hours: '2.00' }, // previous week (Sunday)
        { date: '2027-01-11', hours: '2.00' }, // next week (Monday)
        { date: '2027-03-31', hours: '1.00' }, // a different month entirely
      ],
      { date: WED, hours: '8.00' },
    )
    expect(week).toEqual([
      { date: MON, hours: '4.00' },
      { date: WED, hours: '8.00' },
    ])
  })

  it('keeps both sides of a month-spanning week in one week', () => {
    const week = prospectiveWeek([{ date: '2027-03-31', hours: '2.00' }], {
      date: '2027-04-01',
      hours: '3.00',
    })
    expect(week).toEqual([
      { date: '2027-03-31', hours: '2.00' },
      { date: '2027-04-01', hours: '3.00' },
    ])
  })

  it.each([
    [[], TUE, 3, 'ok'], // first worked day
    [[MON], TUE, 3, 'ok'], // second day, under the cap
    [[MON, TUE], WED, 3, 'warn'], // the third day fills the cap
    [[MON, TUE], WED, 2, 'reject'], // beyond the cap — refused
    [[MON, TUE], TUE, 2, 'warn'], // same-day entry: allowed, cap full
    [[MON, TUE], TUE, 3, 'ok'], // same-day entry, under the cap
  ])(
    'existing %j + incoming %s against cap %d → %s',
    (existingDates, incoming, cap, status) => {
      const result = checkDayCap(
        prospectiveWeek(
          existingDates.map((date) => ({ date, hours: '2.00' })),
          { date: incoming, hours: '8.00' },
        ),
        cap,
      )
      expect(result.status).toBe(status)
    },
  )
})
