import { describe, expect, it } from 'vitest'

import {
  costCreateSchema,
  hoursEntryCreateSchema,
  invoiceRecordSentSchema,
  markInvoicePaidSchema,
  vatSummaryQuerySchema,
} from './schemas.ts'

const VALID_BASE = {
  engagementId: 1,
  date: '2027-01-05',
  kind: 'billable' as const,
  note: null,
}

const VALID_COST = {
  date: '2027-01-05',
  description: 'synthetic cost',
  category: 'tooling' as const,
  amountExVat: '10.00',
  vat: '0.00',
  clientId: null,
  reimbursable: false,
  receiptRef: null,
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

describe('costCreateSchema — the reverse-charge flag (ADR-022)', () => {
  it('accepts the flag explicitly', () => {
    expect(
      costCreateSchema.parse({ ...VALID_COST, reverseCharge: true }),
    ).toMatchObject({ reverseCharge: true })
  })

  it('defaults to false when absent — pre-flag callers stay valid (expand-only contract)', () => {
    expect(costCreateSchema.parse(VALID_COST)).toMatchObject({
      reverseCharge: false,
    })
  })

  it.each(['yes', 1, null])(
    'rejects a non-boolean flag %j',
    (reverseCharge) => {
      expect(() =>
        costCreateSchema.parse({ ...VALID_COST, reverseCharge }),
      ).toThrow()
    },
  )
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

describe('vatSummaryQuerySchema — which return to prepare (ADR-022)', () => {
  it.each([1, 2, 3, 4])('accepts quarter %i', (quarter) => {
    expect(vatSummaryQuerySchema.parse({ year: 2027, quarter })).toEqual({
      year: 2027,
      quarter,
    })
  })

  it.each([0, 5, 2.5, 'Q4', null])('rejects quarter %j', (quarter) => {
    expect(() => vatSummaryQuerySchema.parse({ year: 2027, quarter })).toThrow()
  })

  it('rejects a non-integer year', () => {
    expect(() =>
      vatSummaryQuerySchema.parse({ year: 2027.5, quarter: 1 }),
    ).toThrow()
  })
})
