import { describe, expect, it } from 'vitest'

import {
  quarterDateRange,
  quarterVatSummary,
  SELF_ASSESSMENT_RATE_2027,
  splitVatInclusive,
} from './vat-aangifte'
import type { Quarter, VatCost, VatInvoice } from './vat-aangifte'
import { parseMoney } from './money'

const Q4: Quarter = { year: 2026, quarter: 4 }

// Fixture builders — every row synthetic; real figures never enter the repo.
const invoice = (overrides: Partial<VatInvoice>): VatInvoice => ({
  id: 1,
  invoiceNumber: 'SYN-000',
  clientId: 1,
  kind: 'invoice',
  status: 'sent',
  issuedAt: '2026-11-01',
  billingPeriod: '2026-11-01',
  vatRegime: 'nl_21',
  totalExVat: '100.00',
  vat: '21.00',
  total: '121.00',
  ...overrides,
})

const cost = (overrides: Partial<VatCost>): VatCost => ({
  id: 1,
  date: '2026-11-01',
  description: 'synthetic cost',
  amountExVat: '10.00',
  vat: '2.10',
  reverseCharge: false,
  ...overrides,
})

describe('quarterDateRange — quarters are whole months, Feb/leap-safe', () => {
  it.each([
    [{ year: 2026, quarter: 1 }, '2026-01-01', '2026-03-31'],
    [{ year: 2026, quarter: 2 }, '2026-04-01', '2026-06-30'],
    [{ year: 2026, quarter: 3 }, '2026-07-01', '2026-09-30'],
    [{ year: 2026, quarter: 4 }, '2026-10-01', '2026-12-31'],
    [{ year: 2027, quarter: 1 }, '2027-01-01', '2027-03-31'],
    [{ year: 2028, quarter: 1 }, '2028-01-01', '2028-03-31'], // leap year — Feb never ends a quarter
  ])('%j → %s..%s', (quarter, start, end) => {
    expect(quarterDateRange(quarter as Quarter)).toEqual({ start, end })
  })

  it.each([
    { year: 2026, quarter: 0 },
    { year: 2026, quarter: 5 },
    { year: 2026, quarter: 2.5 },
    { year: 2026.5, quarter: 4 },
  ])('rejects %j', (quarter) => {
    expect(() => quarterDateRange(quarter as Quarter)).toThrow(/quarter/)
  })
})

describe('splitVatInclusive — the ÷1.21 cost-entry rule', () => {
  it.each([
    ['242.00', '200.00', '42.00'], // divides exactly
    ['121.00', '100.00', '21.00'],
    ['60.50', '50.00', '10.50'], // divides exactly
    ['100.00', '82.64', '17.36'], // 100 / 1.21 = 82.6446… → 82.64
    ['10.01', '8.27', '1.74'],
    ['0.61', '0.50', '0.11'], // sub-euro split
    ['-121.00', '-100.00', '-21.00'], // symmetric
  ])('%s → ex %s + btw %s (parts re-add exactly)', (total, ex, vat) => {
    expect(splitVatInclusive(total)).toEqual({ amountExVat: ex, vat })
    expect(parseMoney(ex) + parseMoney(vat)).toBe(parseMoney(total))
  })

  it.each(['12.345', '18,54', 'abc', ''])('rejects %j as a total', (total) => {
    expect(() => splitVatInclusive(total)).toThrow(/money/)
  })
})

describe('SELF_ASSESSMENT_RATE_2027 — rules-as-data', () => {
  it('is pinned at 21 (accountant-verified yearly; changing it is a decision)', () => {
    expect(SELF_ASSESSMENT_RATE_2027).toBe(21)
  })
})

// ---- the golden fixture: SYNTHETIC numbers with Q4 2026's structure.
// Hand-computed expectations:
//   1a   base: 400.00 + 450.00 + 350.00 + 200.00 + 125.00 = 1525.00 → 1525
//        VAT : 84.00 + 94.50 + 73.50 + 42.00 + 26.25       =  320.25 →  320
//   4a   base: 10.00 + 8.71 + 3.00                          =   21.71 →   22
//        VAT : 21.71 × 21% = 4.5591                                    →    5
//   5b   : 21.00 + 10.50 + 24.17 = 55.67 cost VAT
//          55.67 + 4.5591 = 60.2291                                    →   60
//          (component rounding would file 56 + 5 = 61 — rejected, ADR-022)
//   5a   : 320 + 5 = 325 (from the ROUNDED figures — the portal's arithmetic)
//   5e   : 325 − 60 = 265
const I1 = invoice({
  id: 1,
  invoiceNumber: 'SYN-001',
  issuedAt: '2026-10-01', // quarter's first day — in
  billingPeriod: '2026-10-01',
  totalExVat: '400.00',
  vat: '84.00',
  total: '484.00',
})
const I2 = invoice({
  id: 2,
  invoiceNumber: 'SYN-002',
  issuedAt: '2026-11-09',
  billingPeriod: '2026-11-01',
  totalExVat: '450.00',
  vat: '94.50',
  total: '544.50',
})
const I3 = invoice({
  id: 3,
  invoiceNumber: 'SYN-003',
  issuedAt: '2026-12-31', // quarter's last day — in
  billingPeriod: '2026-12-01',
  totalExVat: '350.00',
  vat: '73.50',
  total: '423.50',
})
const I4 = invoice({
  id: 4,
  invoiceNumber: 'SYN-004',
  clientId: 2,
  status: 'paid', // paid counts like sent
  issuedAt: '2026-12-18',
  billingPeriod: '2026-12-01',
  totalExVat: '200.00',
  vat: '42.00',
  total: '242.00',
})
const I5 = invoice({
  id: 5,
  invoiceNumber: 'SYN-005',
  clientId: 2,
  status: 'draft', // drafts never reach the filing
  issuedAt: null,
  billingPeriod: '2027-01-01',
  totalExVat: '999.00',
  vat: '209.79',
  total: '1208.79',
})
const I6 = invoice({
  id: 6,
  invoiceNumber: 'SYN-006',
  clientId: 3,
  issuedAt: '2027-01-12', // issued NEXT quarter — Q4 excludes it
  billingPeriod: '2026-12-01',
  totalExVat: '90.00',
  vat: '18.90',
  total: '108.90',
})
const I7 = invoice({
  id: 7,
  invoiceNumber: 'SYN-007',
  clientId: 4,
  issuedAt: '2026-11-20',
  billingPeriod: '2026-11-01',
  vatRegime: 'non_eu_zero', // foreign regime — warns, never enters 1a
  totalExVat: '300.00',
  vat: '0.00',
  total: '300.00',
})
const I8 = invoice({
  id: 8,
  invoiceNumber: 'SYN-008',
  clientId: 5,
  issuedAt: '2026-10-10', // straddler: Q3 work, Q4 issue — 1a + warning
  billingPeriod: '2026-07-01',
  totalExVat: '125.00',
  vat: '26.25',
  total: '151.25',
})
const I9 = invoice({
  id: 9,
  invoiceNumber: 'SYN-009',
  clientId: 6,
  issuedAt: '2026-12-20',
  billingPeriod: '2026-12-01',
  vatRegime: 'eu_reverse_charge', // foreign regime — warns, never enters 1a
  totalExVat: '500.00',
  vat: '0.00',
  total: '500.00',
})
const C1 = cost({
  id: 11,
  date: '2026-10-05',
  description: 'synthetic NL tool A',
  amountExVat: '100.00',
  vat: '21.00',
})
const C2 = cost({
  id: 12,
  date: '2026-10-01', // quarter's first day — in
  description: 'synthetic NL tool B',
  amountExVat: '50.00',
  vat: '10.50',
})
const C3 = cost({
  id: 13,
  date: '2026-12-02',
  description: 'synthetic NL hardware (business-use split)',
  amountExVat: '115.33',
  vat: '24.17',
})
const C4 = cost({
  id: 14,
  date: '2026-12-07',
  description: 'synthetic non-EU hosting',
  amountExVat: '10.00',
  vat: '0.00',
  reverseCharge: true,
})
const C5 = cost({
  id: 15,
  date: '2026-11-21',
  description: 'synthetic non-EU AI plan',
  amountExVat: '8.71',
  vat: '0.00',
  reverseCharge: true,
})
const C6 = cost({
  id: 16,
  date: '2026-12-31', // quarter's last day — in
  description: 'synthetic non-EU AI credits',
  amountExVat: '3.00',
  vat: '0.00',
  reverseCharge: true,
})
const C7 = cost({
  id: 17,
  date: '2026-12-30',
  description: 'synthetic verify-me subscription',
  amountExVat: '25.00',
  vat: '0.00', // zero VAT, no flag → verify bucket
})
const C8 = cost({
  id: 18,
  date: '2026-09-30', // prior quarter's last day — out
  description: 'synthetic Q3 cost',
  amountExVat: '40.00',
  vat: '8.40',
})
const C9 = cost({
  id: 19,
  date: '2027-01-01', // next quarter's first day — out
  description: 'synthetic Q1 cost',
  amountExVat: '12.00',
  vat: '0.00',
  reverseCharge: true,
})

describe('quarterVatSummary — the golden fixture (ADR-022, portal order)', () => {
  const summary = quarterVatSummary(
    [I1, I2, I3, I4, I5, I6, I7, I8, I9],
    [C1, C2, C3, C4, C5, C6, C7, C8, C9],
    Q4,
  )

  it('computes the six figures plus the portal auto-totals', () => {
    expect(summary.figures).toEqual({
      section1aBase: '1525.00',
      section1aVat: '320.00',
      section4aBase: '22.00',
      section4aVat: '5.00',
      section5b: '60.00',
      section5a: '325.00',
      section5e: '265.00',
    })
  })

  it('exposes the exact pre-rounding derivation', () => {
    expect(summary.derivation).toEqual({
      sum1aBase: '1525.00',
      sum1aVat: '320.25',
      sum4aBase: '21.71',
      sumCostsVat: '55.67',
      selfAssessmentExact: '4.5591',
    })
  })

  it('carries the source rows, date-ordered (draft, next-quarter, and out-of-quarter rows excluded)', () => {
    expect(summary.sources.invoices1a.map((i) => i.id)).toEqual([1, 8, 2, 4, 3])
    expect(summary.sources.costs4a.map((c) => c.id)).toEqual([15, 14, 16])
    expect(summary.sources.costs5b.map((c) => c.id)).toEqual([
      12, 11, 15, 13, 14, 17, 16,
    ])
  })

  it('surfaces all three warning lists', () => {
    expect(summary.warnings.foreignRegimeInvoices.map((i) => i.id)).toEqual([
      7, 9,
    ])
    expect(summary.warnings.verifyBucketCosts.map((c) => c.id)).toEqual([17])
    expect(summary.warnings.straddlingInvoices.map((i) => i.id)).toEqual([8])
  })

  it('rounds the quarter echo back', () => {
    expect(summary.quarter).toEqual(Q4)
  })
})

describe('quarterVatSummary — the portal-order traps', () => {
  it('5b is exact-sum-then-rounded — component rounding would file 61, the return files 60', () => {
    const summary = quarterVatSummary(
      [],
      [
        cost({ vat: '55.67', amountExVat: '265.10' }), // alone would round to 56
        cost({ amountExVat: '21.71', vat: '0.00', reverseCharge: true }), // 4.5591 → 5
      ],
      Q4,
    )
    expect(summary.figures.section5b).toBe('60.00') // not 61 (ADR-022)
    expect(summary.derivation.selfAssessmentExact).toBe('4.5591')
  })

  it('an exact-half section rounds away from zero (10.50 → 11)', () => {
    const summary = quarterVatSummary(
      [
        invoice({ id: 1, totalExVat: '5.25', vat: '1.10', total: '6.35' }),
        invoice({ id: 2, totalExVat: '5.25', vat: '1.10', total: '6.35' }),
      ],
      [],
      Q4,
    )
    expect(summary.figures.section1aBase).toBe('11.00')
    expect(summary.figures.section1aVat).toBe('2.00')
  })

  it('the 5b cost-side exact half rounds away from zero (0.50 → 1)', () => {
    const summary = quarterVatSummary(
      [],
      [cost({ amountExVat: '2.38', vat: '0.50' })],
      Q4,
    )
    expect(summary.figures.section5b).toBe('1.00')
  })

  it('a self-assessment below the half rounds down (2.10 → 2)', () => {
    const summary = quarterVatSummary(
      [],
      [cost({ amountExVat: '10.00', vat: '0.00', reverseCharge: true })],
      Q4,
    )
    expect(summary.figures.section4aBase).toBe('10.00')
    expect(summary.figures.section4aVat).toBe('2.00')
    expect(summary.derivation.selfAssessmentExact).toBe('2.1000')
  })

  it('5a/5e use the ROUNDED figures — the portal auto-totals, never exact-sum rounding', () => {
    const summary = quarterVatSummary(
      [invoice({ totalExVat: '2.33', vat: '0.49', total: '2.82' })],
      [cost({ amountExVat: '2.33', vat: '0.00', reverseCharge: true })],
      Q4,
    )
    // 1a VAT 0.49 → 0 and 4a VAT 0.4893 → 0; the exact sum 0.9793 would round
    // to 1, but the portal adds the ENTERED figures: 5a = 0.
    expect(summary.figures.section1aVat).toBe('0.00')
    expect(summary.figures.section4aVat).toBe('0.00')
    expect(summary.figures.section5a).toBe('0.00')
    expect(summary.figures.section5b).toBe('0.00')
    expect(summary.figures.section5e).toBe('0.00')
  })

  it('a costs-only quarter files a negative 5e — the refund shape', () => {
    const summary = quarterVatSummary(
      [],
      [cost({ amountExVat: '238.10', vat: '50.00' })],
      Q4,
    )
    expect(summary.figures.section5a).toBe('0.00')
    expect(summary.figures.section5b).toBe('50.00')
    expect(summary.figures.section5e).toBe('-50.00')
  })

  it('credit invoices net into 1a at their own issued quarter', () => {
    const summary = quarterVatSummary(
      [
        invoice({ id: 1, totalExVat: '200.00', vat: '42.00', total: '242.00' }),
        invoice({
          id: 2,
          kind: 'credit',
          totalExVat: '-100.00',
          vat: '-21.00',
          total: '-121.00',
        }),
      ],
      [],
      Q4,
    )
    expect(summary.figures.section1aBase).toBe('100.00')
    expect(summary.figures.section1aVat).toBe('21.00')
  })
})

describe('quarterVatSummary — quarter boundaries and warnings', () => {
  it('an empty quarter files all zeros with no sources or warnings', () => {
    const summary = quarterVatSummary([], [], { year: 2026, quarter: 2 })
    expect(summary.figures).toEqual({
      section1aBase: '0.00',
      section1aVat: '0.00',
      section4aBase: '0.00',
      section4aVat: '0.00',
      section5b: '0.00',
      section5a: '0.00',
      section5e: '0.00',
    })
    expect(summary.derivation.selfAssessmentExact).toBe('0.0000')
    expect(summary.sources).toEqual({
      invoices1a: [],
      costs4a: [],
      costs5b: [],
    })
    expect(summary.warnings).toEqual({
      foreignRegimeInvoices: [],
      verifyBucketCosts: [],
      straddlingInvoices: [],
    })
  })

  it('the verify bucket catches unflagged zero-VAT costs — flagged, taxed, and out-of-quarter rows are exempt', () => {
    const costs = [
      cost({ id: 1, date: '2026-10-02', vat: '0.00' }),
      cost({ id: 2, date: '2026-10-03', vat: '0.00', reverseCharge: true }),
      cost({ id: 3, date: '2026-10-04', vat: '2.10' }),
      cost({ id: 4, date: '2027-01-05', vat: '0.00' }),
    ]
    const summary = quarterVatSummary([], costs, Q4)
    expect(summary.warnings.verifyBucketCosts.map((c) => c.id)).toEqual([1])
  })

  it('a straddling invoice figures and warns in the quarter it was ISSUED in, not the work month', () => {
    const straddler = invoice({
      id: 1,
      issuedAt: '2026-10-10',
      billingPeriod: '2026-07-01',
    })
    const q4 = quarterVatSummary([straddler], [], Q4)
    expect(q4.sources.invoices1a.map((i) => i.id)).toEqual([1])
    expect(q4.warnings.straddlingInvoices.map((i) => i.id)).toEqual([1])
    const q3 = quarterVatSummary([straddler], [], { year: 2026, quarter: 3 })
    expect(q3.sources.invoices1a).toEqual([])
    expect(q3.warnings.straddlingInvoices).toEqual([])
  })

  it('a next-quarter issue lands in THAT return with its straddle note (the I6 shape)', () => {
    const q4 = quarterVatSummary([I6], [], Q4)
    expect(q4.sources.invoices1a).toEqual([])
    expect(q4.warnings.straddlingInvoices).toEqual([])
    const q1 = quarterVatSummary([I6], [], { year: 2027, quarter: 1 })
    expect(q1.sources.invoices1a.map((i) => i.id)).toEqual([6])
    expect(q1.warnings.straddlingInvoices.map((i) => i.id)).toEqual([6])
  })
})

describe('quarterVatSummary — boundary validation (parse, don\u2019t assume)', () => {
  it.each(['2026-13-01', '2026-02-30', '2026-10-1', '26-10-01', '2026/10/01'])(
    'rejects malformed cost date %s',
    (date) => {
      expect(() => quarterVatSummary([], [cost({ date })], Q4)).toThrow(/date/)
    },
  )

  it('accepts a real leap day and rejects a fake one (strict round-trip)', () => {
    const leap = quarterVatSummary([], [cost({ date: '2028-02-29' })], {
      year: 2028,
      quarter: 1,
    })
    expect(leap.sources.costs5b.map((c) => c.id)).toEqual([1])
    expect(() =>
      quarterVatSummary([], [cost({ date: '2027-02-29' })], {
        year: 2027,
        quarter: 1,
      }),
    ).toThrow(/date/)
  })

  it.each([['2026-13-01'], ['2026-02-30'], ['2026-10-1']])(
    'rejects malformed invoice dates %s',
    (issuedAt) => {
      expect(() => quarterVatSummary([invoice({ issuedAt })], [], Q4)).toThrow(
        /date/,
      )
    },
  )

  it('refuses a sent invoice without an issued date — broken books, never a silently skipped figure', () => {
    expect(() =>
      quarterVatSummary([invoice({ issuedAt: null })], [], Q4),
    ).toThrow(/issued date/)
  })

  it('refuses a sent invoice without totals', () => {
    expect(() =>
      quarterVatSummary(
        [invoice({ totalExVat: null, vat: null, total: null })],
        [],
        Q4,
      ),
    ).toThrow(/totals/)
  })

  it.each(['sent ', 'unknown'])('refuses status %j', (status) => {
    expect(() =>
      quarterVatSummary(
        [invoice({ status: status as VatInvoice['status'] })],
        [],
        Q4,
      ),
    ).toThrow(/status/)
  })

  it('refuses garbage regimes, flags, and money formats', () => {
    expect(() =>
      quarterVatSummary(
        [invoice({ vatRegime: 'nl_22' as VatInvoice['vatRegime'] })],
        [],
        Q4,
      ),
    ).toThrow(/regime/)
    expect(() =>
      quarterVatSummary(
        [],
        [cost({ reverseCharge: 'yes' as unknown as boolean })],
        Q4,
      ),
    ).toThrow(/reverseCharge/)
    expect(() => quarterVatSummary([], [cost({ vat: '2.105' })], Q4)).toThrow(
      /money/,
    )
    expect(() =>
      quarterVatSummary([invoice({ totalExVat: '100.000' })], [], Q4),
    ).toThrow(/money/)
  })

  it.each([
    { year: 2026, quarter: 0 },
    { year: 2026, quarter: 5 },
    { year: 2026.5, quarter: 4 },
  ])('refuses %j as the quarter', (quarter) => {
    expect(() => quarterVatSummary([], [], quarter as Quarter)).toThrow(
      /quarter/,
    )
  })
})
