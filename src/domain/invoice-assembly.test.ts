import { describe, expect, it } from 'vitest'

import { NothingToInvoiceError, assembleInvoice } from './invoice-assembly'

// Synthetic fixture — no real arrangement numbers (stage rule).
const CLIENT = { country: 'NL', vatId: null }
const RETAINER_ENGAGEMENT = {
  retainerAmount: '2500.00',
  coveredHoursMo: 10,
  overflowRate: '85.00',
  currency: 'EUR',
}
const PAYG_ENGAGEMENT = {
  retainerAmount: null,
  coveredHoursMo: null,
  overflowRate: '85.00',
  currency: 'EUR',
}
const JANUARY = { year: 2027, month: 1 }

describe('assembleInvoice — the pure draft (Stage 3)', () => {
  it('refuses with NothingToInvoiceError when the period holds nothing billable', () => {
    expect(() =>
      assembleInvoice({
        clientId: 1,
        client: CLIENT,
        engagement: PAYG_ENGAGEMENT,
        period: JANUARY,
        hoursEntries: [],
        reimbursableCosts: [],
      }),
    ).toThrow(NothingToInvoiceError)
  })

  it('refuses when the period holds only gifts — logged honestly, never billed', () => {
    expect(() =>
      assembleInvoice({
        clientId: 1,
        client: CLIENT,
        engagement: PAYG_ENGAGEMENT,
        period: JANUARY,
        hoursEntries: [{ date: '2027-01-10', hours: '2.00', kind: 'gift' }],
        reimbursableCosts: [],
      }),
    ).toThrow(NothingToInvoiceError)
  })

  it('builds a full draft: flat retainer + split overflow lines + cost, NL 21%', () => {
    const draft = assembleInvoice({
      clientId: 1,
      client: CLIENT,
      engagement: RETAINER_ENGAGEMENT,
      period: JANUARY,
      hoursEntries: [
        { date: '2027-01-15', hours: '6.00', kind: 'billable' },
        { date: '2027-01-05', hours: '6.00', kind: 'billable' }, // date order: consumes first
        { date: '2027-01-10', hours: '2.00', kind: 'gift' }, // logged, never billed
      ],
      reimbursableCosts: [{ costId: 7, amount: '120.00' }],
    })

    // Draft invariants: number NULL, lifecycle at draft, kind invoice.
    expect(draft.invoiceNumber).toBeNull()
    expect(draft.status).toBe('draft')
    expect(draft.issuedAt).toBeNull()
    expect(draft.paidAt).toBeNull()
    expect(draft.kind).toBe('invoice')
    expect(draft.correctsInvoiceId).toBeNull()

    // Snapshot: period normalized, regime + rate frozen (ADR-016).
    expect(draft.billingPeriod).toBe('2027-01-01')
    expect(draft.vatRegime).toBe('nl_21')
    expect(draft.vatRate).toBe('21.00')
    expect(draft.currency).toBe('EUR')

    // Consumption walk (date order): Jan-05 6h covered (pool 10→4); Jan-10 gift logged,
    // pool untouched; Jan-15 splits 4 covered + 2 overflow. Overflow bills ONE line:
    // 2h × 85.00 = 170.00. Retainer is flat, the cost re-bills ex VAT — cost last.
    expect(draft.lines).toEqual([
      {
        kind: 'retainer',
        hours: null,
        rate: null,
        amount: '2500.00',
        costId: null,
      },
      {
        kind: 'overflow',
        hours: '2.00',
        rate: '85.00',
        amount: '170.00',
        costId: null,
      },
      {
        kind: 'reimbursable_cost',
        hours: null,
        rate: null,
        amount: '120.00',
        costId: 7,
      },
    ])

    // Totals: 2500 + 170 + 120 = 2790.00 → BTW 21% = 585.90 → 3375.90
    expect(draft.totalExVat).toBe('2790.00')
    expect(draft.vat).toBe('585.90')
    expect(draft.total).toBe('3375.90')
  })

  it('pay-as-you-go: no retainer line, every billable hour bills at the single rate', () => {
    const draft = assembleInvoice({
      clientId: 2,
      client: { country: 'US', vatId: null },
      engagement: PAYG_ENGAGEMENT,
      period: JANUARY,
      hoursEntries: [
        { date: '2027-01-03', hours: '1.25', kind: 'billable' }, // 1.25 × 85.00 = 106.25
        { date: '2027-01-04', hours: '2.00', kind: 'billable' },
      ],
      reimbursableCosts: [],
    })
    expect(draft.vatRegime).toBe('non_eu_zero')
    expect(draft.vatRate).toBe('0.00')
    expect(draft.lines).toEqual([
      {
        kind: 'overflow',
        hours: '1.25',
        rate: '85.00',
        amount: '106.25',
        costId: null,
      },
      {
        kind: 'overflow',
        hours: '2.00',
        rate: '85.00',
        amount: '170.00',
        costId: null,
      },
    ])
    expect(draft.totalExVat).toBe('276.25')
    expect(draft.vat).toBe('0.00')
    expect(draft.total).toBe('276.25')
  })

  it('EU reverse charge: regime + zero rate snapshotted; retainer not prorated', () => {
    const draft = assembleInvoice({
      clientId: 3,
      client: { country: 'DE', vatId: 'DE123456789' },
      engagement: RETAINER_ENGAGEMENT,
      period: JANUARY,
      hoursEntries: [],
      reimbursableCosts: [],
    })
    expect(draft.vatRegime).toBe('eu_reverse_charge')
    expect(draft.vatRate).toBe('0.00')
    expect(draft.lines).toEqual([
      {
        kind: 'retainer',
        hours: null,
        rate: null,
        amount: '2500.00',
        costId: null,
      },
    ])
    expect(draft.vat).toBe('0.00')
    expect(draft.total).toBe('2500.00')
  })

  it.each([
    {
      case: 'nothing to invoice — empty month on a pay-as-you-go engagement',
      input: {
        clientId: 4,
        client: CLIENT,
        engagement: PAYG_ENGAGEMENT,
        period: JANUARY,
        hoursEntries: [],
        reimbursableCosts: [],
      },
      message: /nothing to invoice/,
    },
    {
      case: 'retainer without covered hours is incoherent terms',
      input: {
        clientId: 5,
        client: CLIENT,
        engagement: { ...RETAINER_ENGAGEMENT, coveredHoursMo: null },
        period: JANUARY,
        hoursEntries: [],
        reimbursableCosts: [],
      },
      message: /covered hours/,
    },
    {
      case: 'non-positive overflow rate',
      input: {
        clientId: 6,
        client: CLIENT,
        engagement: { ...PAYG_ENGAGEMENT, overflowRate: '0.00' },
        period: JANUARY,
        hoursEntries: [{ date: '2027-01-08', hours: '2.00', kind: 'billable' }],
        reimbursableCosts: [],
      },
      message: /overflow rate must be positive/,
    },
    {
      case: 'non-positive reimbursable cost',
      input: {
        clientId: 7,
        client: CLIENT,
        engagement: RETAINER_ENGAGEMENT,
        period: JANUARY,
        hoursEntries: [],
        reimbursableCosts: [{ costId: 9, amount: '-5.00' }],
      },
      message: /must be positive/,
    },
    {
      case: 'invalid client id',
      input: {
        clientId: 1.5,
        client: CLIENT,
        engagement: RETAINER_ENGAGEMENT,
        period: JANUARY,
        hoursEntries: [],
        reimbursableCosts: [],
      },
      message: /client id/,
    },
  ])('$case → throws', ({ input, message }) => {
    expect(() =>
      assembleInvoice(input as Parameters<typeof assembleInvoice>[0]),
    ).toThrow(message)
  })
})
