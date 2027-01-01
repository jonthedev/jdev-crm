/**
 * Vat-aangifte preparation — ADR-022: the quarterly return's six portal
 * figures computed from the ledger. All sums exact (integer cents, the money
 * kernel); each reported figure is the whole-euro rounding of its OWN exact
 * computation (HALF_AWAY_FROM_ZERO); 5a and 5e are computed from the ROUNDED
 * figures — the portal's own arithmetic, so the view reproduces a filed
 * return exactly.
 *
 * Sources (ADR-022): 1a = invoices, regime nl_21, status sent/paid,
 * `issued_at` in quarter (credit invoices net in at their own issued_at
 * quarter — corrections land where they are issued, not where they correct).
 * 4a = costs flagged reverse-charge, `date` in quarter; the self-assessment
 * is computed at the rules-as-data rate and never stored. 5b = sum of
 * `costs.vat` in the quarter + the exact self-assessment, exact-sum-then-
 * rounded (component rounding is rejected: it is off by a euro exactly when
 * both components round up but their exact sum does not).
 *
 * Warnings, computed here and rendered by the view: foreign-regime invoices
 * in the quarter (sections 3a/3b stay manual — file per the runbook, never
 * silent), zero-VAT costs without the reverse-charge flag (the verify
 * bucket — a forgotten flag can never silently short the 4a filing), and
 * invoices issued in the quarter whose work month sits in another quarter
 * (straddling — the issued_at rule governs, the note shows the timing).
 *
 * Pure per ADR-010: JSON-serializable in/out, no DB, no HTTP, no env.
 */

import {
  formatMoney,
  parseMoney,
  roundDivHalfAwayFromZero,
  sumMoney,
} from './money.ts'
import type { Money } from './money.ts'
import type { VatRegime } from './vat.ts'

/** The 4a self-assessment rate, rules-as-data: accountant-verified yearly, never a magic 0.21. */
export const SELF_ASSESSMENT_RATE_2027 = 21

/** The domestic high rate behind the ÷1.21 cost-entry split (runbook rule 1). */
const NL_VAT_HIGH_RATE_PCT = 21

export type QuarterNumber = 1 | 2 | 3 | 4

export interface Quarter {
  year: number
  quarter: QuarterNumber
}

export interface VatInvoice {
  id: number
  invoiceNumber: string | null
  clientId: number
  kind: 'invoice' | 'credit'
  status: 'draft' | 'sent' | 'paid'
  /** Factuurdatum — governs which return this invoice lands in (ADR-022). NULL while a draft. */
  issuedAt: string | null
  /** The work month, normalized `YYYY-MM-01` (ADR-013). */
  billingPeriod: string
  vatRegime: VatRegime
  /** Drafts may carry NULL totals; a sent/paid invoice in the quarter must not. */
  totalExVat: Money | null
  vat: Money | null
  total: Money | null
}

export interface VatCost {
  id: number
  date: string
  description: string
  amountExVat: Money
  vat: Money
  /** true = non-EU reverse-charge purchase → 4a self-assessment + 5b reclaim (ADR-022). */
  reverseCharge: boolean
}

export interface VatFigures {
  /** Section 1a — base (omzet), whole euros. */
  section1aBase: Money
  /** Section 1a — VAT, whole euros. */
  section1aVat: Money
  /** Section 4a — base, whole euros. */
  section4aBase: Money
  /** Section 4a — self-assessed VAT, whole euros. */
  section4aVat: Money
  /** Section 5b — input tax (voorbelasting), whole euros. */
  section5b: Money
  /** Section 5a — VAT due: 1a VAT + 4a VAT from the ROUNDED figures (the portal auto-total). */
  section5a: Money
  /** Section 5e — total payable: 5a − 5b from the ROUNDED figures (the portal auto-total). */
  section5e: Money
}

export interface VatDerivation {
  /** Exact 1a base sum (the pre-rounding cents). */
  sum1aBase: Money
  /** Exact 1a VAT sum. */
  sum1aVat: Money
  /** Exact 4a base sum. */
  sum4aBase: Money
  /** Exact sum of `costs.vat` in the quarter — the 5b cost side. */
  sumCostsVat: Money
  /**
   * The 4a self-assessment at its exact value, 4 decimal places (e.g. "4.5591")
   * — a derivation display figure, deliberately not a Money (≤ 2dp by contract).
   */
  selfAssessmentExact: string
}

export interface QuarterVatSummary {
  quarter: Quarter
  figures: VatFigures
  derivation: VatDerivation
  sources: {
    /** The sent/paid nl_21 invoices behind 1a, ordered by issued date. */
    invoices1a: VatInvoice[]
    /** The reverse-charge costs behind 4a, ordered by date. */
    costs4a: VatCost[]
    /** Every cost dated in the quarter — the rows behind the 5b cost sum, ordered by date. */
    costs5b: VatCost[]
  }
  warnings: {
    /** Sent/paid invoices in the quarter under a foreign regime — sections 3a/3b stay manual. */
    foreignRegimeInvoices: VatInvoice[]
    /** Zero-VAT unflagged costs in the quarter — confirm before filing. */
    verifyBucketCosts: VatCost[]
    /** Invoices issued in this quarter whose work month sits in another quarter. */
    straddlingInvoices: VatInvoice[]
  }
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * Strict ISO-date validation: format, then a UTC round-trip — V8's lenient
 * Date.parse alone accepts impossible dates (2026-02-30 rolls to March 2),
 * and a money path never trusts a rolled date.
 */
function assertIsoDate(date: string, field: string): void {
  if (!DATE_PATTERN.test(date)) {
    throw new Error(
      `invalid ${field}: ${JSON.stringify(date)} (expected a real YYYY-MM-DD date)`,
    )
  }
  const parsed = new Date(`${date}T00:00:00Z`)
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== Number(date.slice(0, 4)) ||
    parsed.getUTCMonth() !== Number(date.slice(5, 7)) - 1 ||
    parsed.getUTCDate() !== Number(date.slice(8, 10))
  ) {
    throw new Error(
      `invalid ${field}: ${JSON.stringify(date)} (expected a real YYYY-MM-DD date)`,
    )
  }
}

const INVOICE_KINDS: ReadonlySet<string> = new Set(['invoice', 'credit'])
const INVOICE_STATUSES: ReadonlySet<string> = new Set(['draft', 'sent', 'paid'])
const VAT_REGIMES: ReadonlySet<string> = new Set([
  'nl_21',
  'eu_reverse_charge',
  'non_eu_zero',
])

function validateVatInvoice(invoice: VatInvoice): void {
  if (!Number.isInteger(invoice.id)) {
    throw new Error(`invalid invoice id: ${JSON.stringify(invoice.id)}`)
  }
  if (!Number.isInteger(invoice.clientId)) {
    throw new Error(`invoice ${invoice.id}: invalid client id`)
  }
  if (!INVOICE_KINDS.has(invoice.kind)) {
    throw new Error(
      `invoice ${invoice.id}: invalid kind ${JSON.stringify(invoice.kind)}`,
    )
  }
  if (!INVOICE_STATUSES.has(invoice.status)) {
    throw new Error(
      `invoice ${invoice.id}: invalid status ${JSON.stringify(invoice.status)}`,
    )
  }
  if (!VAT_REGIMES.has(invoice.vatRegime)) {
    throw new Error(
      `invoice ${invoice.id}: invalid vat regime ${JSON.stringify(invoice.vatRegime)}`,
    )
  }
  assertIsoDate(invoice.billingPeriod, `invoice ${invoice.id} billing period`)
  if (invoice.issuedAt !== null) {
    assertIsoDate(invoice.issuedAt, `invoice ${invoice.id} issued date`)
  } else if (invoice.status !== 'draft') {
    // ADR-013: issued_at is assigned in the same transaction as the number. A
    // sent/paid invoice without one is broken books — refuse loudly rather
    // than silently skip a figure the filing depends on.
    throw new Error(
      `invoice ${invoice.id} is ${invoice.status} but has no issued date — repair the books before preparing the aangifte`,
    )
  }
  for (const amount of [invoice.totalExVat, invoice.vat, invoice.total]) {
    if (amount !== null) {
      parseMoney(amount)
    }
  }
}

function validateVatCost(cost: VatCost): void {
  if (!Number.isInteger(cost.id)) {
    throw new Error(`invalid cost id: ${JSON.stringify(cost.id)}`)
  }
  assertIsoDate(cost.date, `cost ${cost.id} date`)
  if (typeof cost.description !== 'string' || cost.description.trim() === '') {
    throw new Error(`cost ${cost.id}: invalid description`)
  }
  parseMoney(cost.amountExVat)
  parseMoney(cost.vat)
  if (typeof cost.reverseCharge !== 'boolean') {
    throw new Error(`cost ${cost.id}: reverseCharge must be a boolean`)
  }
}

function assertValidQuarter(quarter: Quarter): void {
  if (
    !Number.isInteger(quarter.year) ||
    !Number.isInteger(quarter.quarter) ||
    quarter.quarter < 1 ||
    quarter.quarter > 4
  ) {
    throw new Error(`invalid quarter: ${JSON.stringify(quarter)}`)
  }
}

/** The quarter's inclusive date range — quarters are whole months; the end is Feb/leap-safe (hours.ts precedent). */
export function quarterDateRange(quarter: Quarter): {
  start: string
  end: string
} {
  assertValidQuarter(quarter)
  const firstMonth = (quarter.quarter - 1) * 3 + 1
  const lastMonth = firstMonth + 2
  const mm = (month: number) => String(month).padStart(2, '0')
  const lastDay = new Date(Date.UTC(quarter.year, lastMonth, 0)).getUTCDate()
  return {
    start: `${quarter.year}-${mm(firstMonth)}-01`,
    end: `${quarter.year}-${mm(lastMonth)}-${String(lastDay).padStart(2, '0')}`,
  }
}

/** True when a VALIDATED ISO date's (year, month) falls inside the quarter. */
function dateInQuarter(date: string, quarter: Quarter): boolean {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const firstMonth = (quarter.quarter - 1) * 3 + 1
  return year === quarter.year && month >= firstMonth && month <= firstMonth + 2
}

function byDate(a: { date: string }, b: { date: string }): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0
}

function byIssuedAt(
  a: { issuedAt: string | null },
  b: { issuedAt: string | null },
): number {
  // Rows reaching the sort always carry issuedAt (the in-quarter filter guarantees
  // it); the fallback keeps the comparator total for the type, not for behavior.
  const aKey = a.issuedAt ?? ''
  const bKey = b.issuedAt ?? ''
  return aKey < bKey ? -1 : aKey > bKey ? 1 : 0
}

/** Whole-euro rounding of an exact value held in integer cents. */
function wholeEuros(cents: number): number {
  return Number(roundDivHalfAwayFromZero(BigInt(cents), 100n))
}

/**
 * Whole-euro rounding of an exact value held in cent·basis-point units
 * (10⁻⁶ euro) — the self-assessment product, never cent-rounded first
 * (ADR-022: 14.6181 → 15).
 */
function wholeEurosFromUnits(units: bigint): number {
  return Number(roundDivHalfAwayFromZero(units, 1000000n))
}

/**
 * The exact self-assessment as a 4-decimal string. The rate carries two
 * trailing zeros in basis points, so cent·bp units are exact at 10⁻⁴ euro —
 * no rounding happens here, only formatting.
 */
function formatExact4dp(units: bigint): string {
  const sign = units < 0n ? '-' : ''
  const absolute = units < 0n ? -units : units
  const tenThousandths = absolute / 100n
  const whole = tenThousandths / 10000n
  const fraction = tenThousandths % 10000n
  return `${sign}${whole}.${fraction.toString().padStart(4, '0')}`
}

export function quarterVatSummary(
  invoices: VatInvoice[],
  costs: VatCost[],
  quarter: Quarter,
): QuarterVatSummary {
  assertValidQuarter(quarter)
  for (const invoice of invoices) {
    validateVatInvoice(invoice)
  }
  for (const cost of costs) {
    validateVatCost(cost)
  }

  // Sent/paid invoices whose factuurdatum lands in the quarter (ADR-022 — the quarter rule).
  const inQuarter = invoices.filter(
    (invoice) =>
      (invoice.status === 'sent' || invoice.status === 'paid') &&
      invoice.issuedAt !== null &&
      dateInQuarter(invoice.issuedAt, quarter),
  )

  // ---- 1a: domestic (nl_21) invoices ----
  const invoices1a = inQuarter
    .filter((invoice) => invoice.vatRegime === 'nl_21')
    .sort(byIssuedAt)
  const baseParts: number[] = []
  const vatParts: number[] = []
  for (const invoice of invoices1a) {
    if (invoice.totalExVat === null || invoice.vat === null) {
      throw new Error(
        `invoice ${invoice.id} is ${invoice.status} but carries no totals — repair the books before preparing the aangifte`,
      )
    }
    baseParts.push(parseMoney(invoice.totalExVat))
    vatParts.push(parseMoney(invoice.vat))
  }
  const sum1aBaseCents = sumMoney(baseParts)
  const sum1aVatCents = sumMoney(vatParts)

  // ---- 4a: reverse-charge costs dated in the quarter ----
  const costsInQuarter = costs.filter((cost) =>
    dateInQuarter(cost.date, quarter),
  )
  const costs4a = costsInQuarter
    .filter((cost) => cost.reverseCharge)
    .sort(byDate)
  const sum4aBaseCents = sumMoney(
    costs4a.map((cost) => parseMoney(cost.amountExVat)),
  )

  // The self-assessment, exact: base cents × rate basis points = cent·bp
  // (10⁻⁶ euro) — kept as a BigInt product, never rounded to cents (ADR-022).
  const selfAssessmentUnits =
    BigInt(sum4aBaseCents) * BigInt(SELF_ASSESSMENT_RATE_2027 * 100)

  // ---- 5b: the quarter's costs.vat + the exact self-assessment ----
  const sumCostsVatCents = sumMoney(
    costsInQuarter.map((cost) => parseMoney(cost.vat)),
  )
  const fiveBUnits = BigInt(sumCostsVatCents) * 10000n + selfAssessmentUnits

  // ---- reported figures: each the rounding of its own exact computation ----
  const section1aBaseEur = wholeEuros(sum1aBaseCents)
  const section1aVatEur = wholeEuros(sum1aVatCents)
  const section4aBaseEur = wholeEuros(sum4aBaseCents)
  const section4aVatEur = wholeEurosFromUnits(selfAssessmentUnits)
  const section5bEur = wholeEurosFromUnits(fiveBUnits)
  // 5a/5e from the ROUNDED values — the portal's own arithmetic (ADR-022).
  const section5aEur = section1aVatEur + section4aVatEur
  const section5eEur = section5aEur - section5bEur

  const costs5b = [...costsInQuarter].sort(byDate)

  return {
    quarter: { year: quarter.year, quarter: quarter.quarter },
    figures: {
      section1aBase: formatMoney(section1aBaseEur * 100),
      section1aVat: formatMoney(section1aVatEur * 100),
      section4aBase: formatMoney(section4aBaseEur * 100),
      section4aVat: formatMoney(section4aVatEur * 100),
      section5b: formatMoney(section5bEur * 100),
      section5a: formatMoney(section5aEur * 100),
      section5e: formatMoney(section5eEur * 100),
    },
    derivation: {
      sum1aBase: formatMoney(sum1aBaseCents),
      sum1aVat: formatMoney(sum1aVatCents),
      sum4aBase: formatMoney(sum4aBaseCents),
      sumCostsVat: formatMoney(sumCostsVatCents),
      selfAssessmentExact: formatExact4dp(selfAssessmentUnits),
    },
    sources: { invoices1a, costs4a, costs5b },
    warnings: {
      foreignRegimeInvoices: inQuarter
        .filter((invoice) => invoice.vatRegime !== 'nl_21')
        .sort(byIssuedAt),
      verifyBucketCosts: costsInQuarter
        .filter((cost) => parseMoney(cost.vat) === 0 && !cost.reverseCharge)
        .sort(byDate),
      straddlingInvoices: inQuarter
        .filter((invoice) => !dateInQuarter(invoice.billingPeriod, quarter))
        .sort(byIssuedAt),
    },
  }
}

/**
 * Split a VAT-inclusive total into ex-VAT and BTW — the runbook's ÷1.21 rule
 * for cost entry: enter the exact EUR paid, split at the domestic high rate.
 * The BTW side is total − ex so the parts always re-add to the total exactly.
 * Symmetric for negatives (the kernel's rounding mode handles the sign).
 */
export function splitVatInclusive(total: Money): {
  amountExVat: Money
  vat: Money
} {
  const totalCents = parseMoney(total)
  const divisor = BigInt(100 + NL_VAT_HIGH_RATE_PCT)
  const exCents = Number(
    roundDivHalfAwayFromZero(BigInt(totalCents) * 100n, divisor),
  )
  if (!Number.isSafeInteger(exCents)) {
    throw new Error(`vat split result exceeds the safe integer range: ${total}`)
  }
  return {
    amountExVat: formatMoney(exCents),
    vat: formatMoney(totalCents - exCents),
  }
}
