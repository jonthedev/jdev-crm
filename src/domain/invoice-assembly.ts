/**
 * Invoice assembly — the pure heart of Stage 3. Combines retainer (flat, never
 * prorated), computed overflow lines (hours × the single signed rate, ADR-017),
 * and reimbursable-cost lines (ADR-007) into a draft ready for the `invoices`
 * + `invoice_lines` tables: period normalized to `YYYY-MM-01`, VAT regime and
 * rate snapshotted (ADR-016 — history never shifts with client changes),
 * totals computed by `computeTotals`, number NULL (assigned at draft → sent,
 * ADR-009).
 *
 * Reimbursable costs re-bill at their ex-VAT amount under the invoice's regime:
 * VAT applies once per invoice on the subtotal (approved in the Stage 2
 * review), never per line. A draft with no lines throws — "no uninvoiced work"
 * means an empty invoice is a bug, not a document.
 *
 * Pure per ADR-010: JSON-serializable in/out, no DB, no HTTP, no env.
 */

import { classifyHours, billingPeriodStart } from './hours.ts'
import type { BillingPeriod, HoursEntry } from './hours.ts'
import { formatMoney, multiplyMoney, parseMoney, sumMoney } from './money.ts'
import type { Money } from './money.ts'
import { computeTotals, deriveVatRegime } from './vat.ts'
import type { VatRegime } from './vat.ts'

/**
 * Expected user-facing refusal (e.g. wrong period picked): the boundary maps
 * this to the `domain` error code. Domain-local per ADR-010 purity — the
 * boundary imports the domain, never the reverse.
 */
export class NothingToInvoiceError extends Error {}

/** The BTW rate each regime bills at — rules-as-data (ADR-009/016). */
export const VAT_RATE_BY_REGIME: Record<VatRegime, Money> = {
  nl_21: '21.00',
  eu_reverse_charge: '0.00',
  non_eu_zero: '0.00',
}

export interface ClientVatProfile {
  country: string
  vatId: string | null
}

export interface EngagementBillingTerms {
  retainerAmount: Money | null
  coveredHoursMo: number | null
  overflowRate: Money
  currency: string
}

export interface ReimbursableCost {
  costId: number
  /** Ex-VAT amount re-billed under the invoice's regime (see module comment). */
  amount: Money
}

export interface AssembleInvoiceInput {
  clientId: number
  client: ClientVatProfile
  engagement: EngagementBillingTerms
  period: BillingPeriod
  hoursEntries: HoursEntry[]
  reimbursableCosts: ReimbursableCost[]
}

export type InvoiceLineKind = 'retainer' | 'overflow' | 'reimbursable_cost'

export interface DraftInvoiceLine {
  kind: InvoiceLineKind
  /** Flat lines (retainer, cost) bill no hours; overflow lines carry both. */
  hours: Money | null
  rate: Money | null
  amount: Money
  /** Reimbursable-cost lines carry the cost they bill — one line per cost, ever (ADR-007). */
  costId: number | null
}

export interface InvoiceDraft {
  clientId: number
  /** Normalized to `YYYY-MM-01` (ADR-013). */
  billingPeriod: Money
  /** NULL while a draft; minted transactionally at draft → sent (ADR-009). */
  invoiceNumber: null
  status: 'draft'
  issuedAt: null
  paidAt: null
  kind: 'invoice'
  correctsInvoiceId: null
  currency: string
  vatRegime: VatRegime
  vatRate: Money
  totalExVat: Money
  vat: Money
  total: Money
  lines: DraftInvoiceLine[]
}

export function assembleInvoice(input: AssembleInvoiceInput): InvoiceDraft {
  if (!Number.isInteger(input.clientId)) {
    throw new Error(`invalid client id: ${JSON.stringify(input.clientId)}`)
  }
  const billingPeriod = billingPeriodStart(input.period)

  const { regime } = deriveVatRegime(input.client.country, input.client.vatId)
  const vatRate = VAT_RATE_BY_REGIME[regime]

  const currency = input.engagement.currency
  if (typeof currency !== 'string' || currency.trim() === '') {
    throw new Error(`invalid currency: ${JSON.stringify(currency)}`)
  }
  const overflowRateCents = parseMoney(input.engagement.overflowRate)
  if (overflowRateCents <= 0) {
    throw new Error(
      `overflow rate must be positive: ${JSON.stringify(input.engagement.overflowRate)}`,
    )
  }

  const retainer = input.engagement.retainerAmount
  const coveredHoursMo = input.engagement.coveredHoursMo
  if (retainer !== null && (coveredHoursMo === null || coveredHoursMo <= 0)) {
    throw new Error('a retainer engagement must carry positive covered hours')
  }

  const lines: DraftInvoiceLine[] = []

  if (retainer !== null) {
    const retainerCents = parseMoney(retainer)
    if (retainerCents <= 0) {
      throw new Error(`retainer must be positive: ${JSON.stringify(retainer)}`)
    }
    lines.push({
      kind: 'retainer',
      hours: null,
      rate: null,
      amount: retainer,
      costId: null,
    })
  }

  const classification = classifyHours(
    input.hoursEntries,
    { coveredHoursMo },
    input.period,
  )
  for (const entry of classification.entries) {
    if (entry.classification !== 'overflow') {
      continue
    }
    const overflowHoursCents = parseMoney(entry.hours)
    lines.push({
      kind: 'overflow',
      hours: entry.hours,
      rate: input.engagement.overflowRate,
      amount: formatMoney(multiplyMoney(overflowHoursCents, overflowRateCents)),
      costId: null,
    })
  }

  for (const cost of input.reimbursableCosts) {
    if (!Number.isInteger(cost.costId)) {
      throw new Error(`invalid cost id: ${JSON.stringify(cost.costId)}`)
    }
    const costCents = parseMoney(cost.amount)
    if (costCents <= 0) {
      throw new Error(`reimbursable cost ${cost.costId} must be positive`)
    }
    lines.push({
      kind: 'reimbursable_cost',
      hours: null,
      rate: null,
      amount: cost.amount,
      costId: cost.costId,
    })
  }

  if (lines.length === 0) {
    throw new NothingToInvoiceError(
      `nothing to invoice for ${billingPeriod}: no retainer, no overflow, no reimbursable costs`,
    )
  }

  const totals = computeTotals(
    lines.map((line) => ({ amount: line.amount })),
    vatRate,
  )
  const lineTotalCents = sumMoney(lines.map((line) => parseMoney(line.amount)))
  if (lineTotalCents !== parseMoney(totals.totalExVat)) {
    // Defensive: computeTotals sums exactly; a mismatch means a kernel contract broke.
    throw new Error(
      'internal error: line subtotal disagrees with computed totals',
    )
  }

  return {
    clientId: input.clientId,
    billingPeriod,
    invoiceNumber: null,
    status: 'draft',
    issuedAt: null,
    paidAt: null,
    kind: 'invoice',
    correctsInvoiceId: null,
    currency,
    vatRegime: regime,
    vatRate,
    totalExVat: totals.totalExVat,
    vat: totals.vat,
    total: totals.total,
    lines,
  }
}
