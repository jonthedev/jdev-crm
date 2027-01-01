import { and, asc, eq, gte, lte } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { hoursEntries, invoices } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'
import { billingPeriodEnd, billingPeriodStart } from '../../domain/hours.ts'
import { getEngagement } from './engagements.ts'

export async function listHours(
  engagementId: number,
  period?: { year: number; month: number },
) {
  const filters = [eq(hoursEntries.engagementId, engagementId)]
  if (period) {
    // Domain bounds — Feb/leap-year/30-day months are exact; a hardcoded
    // "-31" crashed Postgres on 2027-02-31 (found in review, 2026-12-30).
    filters.push(gte(hoursEntries.date, billingPeriodStart(period)))
    filters.push(lte(hoursEntries.date, billingPeriodEnd(period)))
  }
  return getDb()
    .select()
    .from(hoursEntries)
    .where(and(...filters))
    .orderBy(asc(hoursEntries.date))
}

export async function createHoursEntry(data: typeof hoursEntries.$inferInsert) {
  const [row] = await getDb().insert(hoursEntries).values(data).returning()
  return row
}

/**
 * The invoice covering a client's calendar month, if any — the period-freeze
 * read. billing_period is a DATE column, so the month matches by exact range
 * bounds (LIKE doesn't exist for dates).
 */
export async function coveringInvoice(
  clientId: number,
  month: string,
): Promise<{ invoiceNumber: string | null; status: string } | undefined> {
  const period = {
    year: Number(month.slice(0, 4)),
    month: Number(month.slice(5, 7)),
  }
  const rows = await getDb()
    .select({
      invoiceNumber: invoices.invoiceNumber,
      status: invoices.status,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.clientId, clientId),
        gte(invoices.billingPeriod, billingPeriodStart(period)),
        lte(invoices.billingPeriod, billingPeriodEnd(period)),
      ),
    )
    .limit(1)
  return rows.at(0)
}

export function frozenMessage(
  month: string,
  covering: { invoiceNumber: string | null; status: string },
): string {
  const coveredBy =
    covering.invoiceNumber !== null
      ? `invoice ${covering.invoiceNumber}`
      : 'a draft'
  const remedy =
    covering.status === 'draft'
      ? 'delete the draft first, then correct the hours and re-assemble'
      : 'corrections are credit invoices (ADR-009)'
  return `hours from ${month} are covered by ${coveredBy} (${covering.status}) — the period is frozen: ${remedy}`
}

export async function deleteHoursEntry(id: number) {
  const rows = await getDb()
    .select()
    .from(hoursEntries)
    .where(eq(hoursEntries.id, id))
  if (rows.length === 0) {
    throw new AppError('not_found', `hours entry ${id} does not exist`)
  }
  const entry = rows[0]
  const engagement = await getEngagement(entry.engagementId)
  const month = entry.date.slice(0, 7)
  const covering = await coveringInvoice(engagement.clientId, month)
  if (covering !== undefined) {
    // Deletions refuse on ANY covering invoice — drafts freeze, sent/paid
    // periods are corrected by credit invoices (ADR-009).
    throw new AppError('domain', frozenMessage(month, covering))
  }
  const deleted = await getDb()
    .delete(hoursEntries)
    .where(eq(hoursEntries.id, id))
    .returning({ id: hoursEntries.id })
  if (deleted.length === 0) {
    throw new AppError('not_found', `hours entry ${id} does not exist`)
  }
  return deleted[0]
}
