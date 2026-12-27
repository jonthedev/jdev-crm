import { describe, expect, it } from 'vitest'

import { checkDayCap } from './day-cap'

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
