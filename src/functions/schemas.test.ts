import { describe, expect, it } from 'vitest'

import {
  hoursEntryCreateSchema,
  invoiceRecordSentSchema,
  markInvoicePaidSchema,
} from './schemas.ts'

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

describe('invoiceRecordSentSchema / markInvoicePaidSchema — lane B recording', () => {
  it('accepts a Wise reference with an ISO issue date', () => {
    expect(
      invoiceRecordSentSchema.parse({
        invoiceId: 3,
        invoiceNumber: 'INV-002',
        issuedAt: '2027-01-31',
      }),
    ).toMatchObject({ invoiceNumber: 'INV-002' })
  })

  it.each([
    { invoiceId: 3, invoiceNumber: '', issuedAt: '2027-01-31' },
    { invoiceId: 3, invoiceNumber: 'INV-002', issuedAt: '31-01-2027' },
    { invoiceId: 3, issuedAt: '2027-01-31' },
  ])('rejects %j', (input) => {
    expect(() => invoiceRecordSentSchema.parse(input)).toThrow()
  })

  it('markInvoicePaidSchema requires an ISO paid date', () => {
    expect(
      markInvoicePaidSchema.parse({ invoiceId: 3, paidAt: '2027-02-11' }),
    ).toMatchObject({ paidAt: '2027-02-11' })
    expect(() =>
      markInvoicePaidSchema.parse({ invoiceId: 3, paidAt: '11-02-2027' }),
    ).toThrow()
  })
})
