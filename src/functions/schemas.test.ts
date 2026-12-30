import { describe, expect, it } from 'vitest'

import { hoursEntryCreateSchema } from './schemas.ts'

const VALID_BASE = {
  engagementId: 1,
  date: '2027-01-05',
  kind: 'billable' as const,
  note: null,
}

describe('hoursEntryCreateSchema — per-day bound: > 0 and ≤ 24', () => {
  it.each(['8.00', '7.5', '0.25', '24.00'])('accepts %s hours', (hours) => {
    expect(
      hoursEntryCreateSchema.parse({ ...VALID_BASE, hours }),
    ).toMatchObject({ hours })
  })

  it.each(['0.00', '-3.00', '24.01', '40.01', '40'])(
    'rejects %s hours',
    (hours) => {
      expect(() =>
        hoursEntryCreateSchema.parse({ ...VALID_BASE, hours }),
      ).toThrow(/positive|at most 24/)
    },
  )

  it('rejects non-decimal formats before the bound applies', () => {
    expect(() =>
      hoursEntryCreateSchema.parse({ ...VALID_BASE, hours: '7.555' }),
    ).toThrow(/decimal/)
  })
})
