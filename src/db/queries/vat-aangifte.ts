import { and, asc, gte, inArray, lte } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { costs, invoices } from '../schema.ts'
import { quarterDateRange } from '../../domain/vat-aangifte.ts'
import type { Quarter, VatCost, VatInvoice } from '../../domain/vat-aangifte.ts'

/**
 * The aangifte prep reads (ADR-022) — bounded by the quarter's date range so
 * the fetch scales with the return being prepared, not the books. Column
 * projections mirror the domain's VatInvoice/VatCost shapes exactly (numeric
 * → string, dates → ISO strings), so rows pass straight into
 * `quarterVatSummary`, which re-validates at its own boundary.
 */

/** Sent/paid invoices whose factuurdatum lands in the quarter — the 1a source (credits included). */
export async function listVatInvoices(quarter: Quarter): Promise<VatInvoice[]> {
  const { start, end } = quarterDateRange(quarter)
  return getDb()
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      clientId: invoices.clientId,
      kind: invoices.kind,
      status: invoices.status,
      issuedAt: invoices.issuedAt,
      billingPeriod: invoices.billingPeriod,
      vatRegime: invoices.vatRegime,
      totalExVat: invoices.totalExVat,
      vat: invoices.vat,
      total: invoices.total,
    })
    .from(invoices)
    .where(
      and(
        inArray(invoices.status, ['sent', 'paid']),
        gte(invoices.issuedAt, start),
        lte(invoices.issuedAt, end),
      ),
    )
    .orderBy(asc(invoices.issuedAt))
}

/** Costs dated in the quarter — both the 4a source (reverse-charge) and the 5b cost side. */
export async function listVatCosts(quarter: Quarter): Promise<VatCost[]> {
  const { start, end } = quarterDateRange(quarter)
  return getDb()
    .select({
      id: costs.id,
      date: costs.date,
      description: costs.description,
      amountExVat: costs.amountExVat,
      vat: costs.vat,
      reverseCharge: costs.reverseCharge,
    })
    .from(costs)
    .where(and(gte(costs.date, start), lte(costs.date, end)))
    .orderBy(asc(costs.date))
}
