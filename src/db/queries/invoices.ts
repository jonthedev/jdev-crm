import { and, asc, desc, eq, isNotNull, like, sql } from 'drizzle-orm'

import { getDb } from '../index.ts'
import {
  clients,
  costs,
  engagements,
  invoiceLines,
  invoices,
} from '../schema.ts'
import { AppError } from '../../functions/errors.ts'
import { billableHoursByMonth } from '../../domain/hours.ts'
import {
  formatInvoiceNumber,
  nextInvoiceSequence,
} from '../../domain/invoice-number.ts'
import type { InvoiceDraft } from '../../domain/invoice-assembly.ts'
import { listHours } from './hours.ts'

/** Insert the assembled draft + its lines atomically. */
export async function createDraftInvoice(draft: InvoiceDraft) {
  return getDb().transaction(async (tx) => {
    const [invoice] = await tx
      .insert(invoices)
      .values({
        clientId: draft.clientId,
        billingPeriod: draft.billingPeriod,
        status: 'draft',
        kind: 'invoice',
        currency: draft.currency,
        vatRegime: draft.vatRegime,
        vatRate: draft.vatRate,
        totalExVat: draft.totalExVat,
        vat: draft.vat,
        total: draft.total,
      })
      .returning()
    await tx.insert(invoiceLines).values(
      draft.lines.map((line) => ({
        invoiceId: invoice.id,
        kind: line.kind,
        hours: line.hours,
        rate: line.rate,
        amount: line.amount,
        costId: line.costId ?? null,
      })),
    )
    return { ...invoice, lines: draft.lines }
  })
}

export async function getInvoice(id: number) {
  const invoicesFound = await getDb()
    .select()
    .from(invoices)
    .where(eq(invoices.id, id))
  if (invoicesFound.length === 0) {
    throw new AppError('not_found', `invoice ${id} does not exist`)
  }
  const invoice = invoicesFound[0]
  // Lane B (ADR-019): reimbursable lines carry the cost description for the
  // Wise worksheet — read-side join, no schema change.
  const lines = await getDb()
    .select({
      id: invoiceLines.id,
      invoiceId: invoiceLines.invoiceId,
      kind: invoiceLines.kind,
      hours: invoiceLines.hours,
      rate: invoiceLines.rate,
      amount: invoiceLines.amount,
      costId: invoiceLines.costId,
      costDescription: costs.description,
    })
    .from(invoiceLines)
    .leftJoin(costs, eq(costs.id, invoiceLines.costId))
    .where(eq(invoiceLines.invoiceId, id))
    .orderBy(asc(invoiceLines.id))
  return { ...invoice, lines }
}

export async function listInvoices(clientId?: number) {
  const base = getDb()
    .select({
      id: invoices.id,
      clientId: invoices.clientId,
      clientName: clients.name,
      billingPeriod: invoices.billingPeriod,
      invoiceNumber: invoices.invoiceNumber,
      status: invoices.status,
      kind: invoices.kind,
      currency: invoices.currency,
      vatRegime: invoices.vatRegime,
      vatRate: invoices.vatRate,
      totalExVat: invoices.totalExVat,
      vat: invoices.vat,
      total: invoices.total,
      issuedAt: invoices.issuedAt,
      paidAt: invoices.paidAt,
    })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
  return clientId === undefined
    ? base.orderBy(desc(invoices.billingPeriod))
    : base
        .where(eq(invoices.clientId, clientId))
        .orderBy(desc(invoices.billingPeriod))
}

/**
 * Lane B (ADR-019): the draft was invoiced in Wise — store its number of
 * record (Wise mints the sequence; the CRM's own minter stays unused).
 */
export async function recordInvoiceSent(
  id: number,
  invoiceNumber: string,
  issuedAt: string,
) {
  const invoicesFound = await getDb()
    .select()
    .from(invoices)
    .where(eq(invoices.id, id))
  if (invoicesFound.length === 0) {
    throw new AppError('not_found', `invoice ${id} does not exist`)
  }
  if (invoicesFound[0].status !== 'draft') {
    throw new AppError(
      'domain',
      `invoice ${id} is already ${invoicesFound[0].status}`,
    )
  }
  const updated = await getDb()
    .update(invoices)
    .set({ invoiceNumber, status: 'sent', issuedAt })
    .where(and(eq(invoices.id, id), eq(invoices.status, 'draft')))
    .returning()
  if (updated.length === 0) {
    throw new AppError(
      'domain',
      `invoice ${id} was recorded by a concurrent operation`,
    )
  }
  return updated[0]
}

/** Paid when the money lands — only from sent, per the status flow. */
export async function markInvoicePaid(id: number, paidAt: string) {
  const invoicesFound = await getDb()
    .select()
    .from(invoices)
    .where(eq(invoices.id, id))
  if (invoicesFound.length === 0) {
    throw new AppError('not_found', `invoice ${id} does not exist`)
  }
  if (invoicesFound[0].status !== 'sent') {
    throw new AppError(
      'domain',
      `invoice ${id} is ${invoicesFound[0].status} — only sent invoices can be marked paid`,
    )
  }
  const updated = await getDb()
    .update(invoices)
    .set({ status: 'paid', paidAt })
    .where(and(eq(invoices.id, id), eq(invoices.status, 'sent')))
    .returning()
  if (updated.length === 0) {
    throw new AppError(
      'domain',
      `invoice ${id} was paid by a concurrent operation`,
    )
  }
  return updated[0]
}

export interface DraftableMonth {
  year: number
  month: number
  /** Billable hours in the month — gifts never bill (ADR-012). Server-computed. */
  hours: string
  /** A draft/sent invoice already exists for this client + period (ADR-013 index). */
  drafted: boolean
}

export interface DraftablePeriod {
  engagementId: number
  clientId: number
  clientName: string
  startedAt: string
  endedAt: string | null
  active: boolean
  currency: string
  months: DraftableMonth[]
}

/**
 * The "what's unbilled" read (flow pass): every engagement with its
 * months-that-hold-billable-hours, flagged when that client+period already
 * carries an invoice. Sums are computed here — the UI renders them.
 */
export async function listDraftablePeriods(): Promise<DraftablePeriod[]> {
  const db = getDb()
  const engagementRows = await db
    .select({
      id: engagements.id,
      clientId: engagements.clientId,
      clientName: clients.name,
      startedAt: engagements.startedAt,
      endedAt: engagements.endedAt,
      active: engagements.active,
      currency: engagements.currency,
    })
    .from(engagements)
    .innerJoin(clients, eq(clients.id, engagements.clientId))
    .orderBy(asc(engagements.clientId), asc(engagements.id))

  const invoiceRows = await db
    .select({
      clientId: invoices.clientId,
      billingPeriod: invoices.billingPeriod,
    })
    .from(invoices)
  const invoiced = new Set(
    invoiceRows.map(
      (row) => `${row.clientId}:${row.billingPeriod.slice(0, 7)}`,
    ),
  )

  const periods: DraftablePeriod[] = []
  for (const engagement of engagementRows) {
    const entries = await listHours(engagement.id)
    const months: DraftableMonth[] = billableHoursByMonth(
      entries.map((entry) => ({
        date: entry.date,
        hours: entry.hours,
        kind: entry.kind,
      })),
    ).map((month) => {
      const key = `${engagement.clientId}:${month.year}-${String(month.month).padStart(2, '0')}`
      return { ...month, drafted: invoiced.has(key) }
    })
    periods.push({
      engagementId: engagement.id,
      clientId: engagement.clientId,
      clientName: engagement.clientName,
      startedAt: engagement.startedAt,
      endedAt: engagement.endedAt,
      active: engagement.active,
      currency: engagement.currency,
      months,
    })
  }
  return periods
}

/**
 * Drafts are working documents — deletable until sent. Sent invoices are
 * permanent (ADR-009): refused here, corrected by credit invoices. Deleting
 * a draft cascades its lines and releases the period's freeze.
 */
export async function deleteInvoiceDraft(id: number) {
  const invoicesFound = await getDb()
    .select()
    .from(invoices)
    .where(eq(invoices.id, id))
  if (invoicesFound.length === 0) {
    throw new AppError('not_found', `invoice ${id} does not exist`)
  }
  if (invoicesFound[0].status !== 'draft') {
    throw new AppError(
      'domain',
      `invoice ${id} is ${invoicesFound[0].status} — sent invoices are permanent; corrections are credit invoices (ADR-009)`,
    )
  }
  const deleted = await getDb()
    .delete(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.status, 'draft')))
    .returning({ id: invoices.id })
  if (deleted.length === 0) {
    throw new AppError(
      'domain',
      `invoice ${id} was deleted by a concurrent operation`,
    )
  }
  return deleted[0]
}

/**
 * Draft → sent: the gapless number assignment (ADR-009), inside one
 * transaction. An advisory transaction lock keyed by the issue year
 * serializes concurrent senders without a counter table; numbers are minted
 * from the provably-sequential existing set (`nextInvoiceSequence` throws on
 * gaps/corruption); a second guard re-checks status inside the UPDATE.
 *
 * Lane B (ADR-019): not the operational path — Wise mints the numbers of
 * record; `recordInvoiceSent` above records them. Kept, tested, unused.
 */
export async function sendInvoice(id: number) {
  return getDb().transaction(async (tx) => {
    const invoicesFound = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, id))
    if (invoicesFound.length === 0) {
      throw new AppError('not_found', `invoice ${id} does not exist`)
    }
    const invoice = invoicesFound[0]
    if (invoice.status !== 'draft') {
      throw new AppError('domain', `invoice ${id} is already ${invoice.status}`)
    }

    const issuedAt = new Date().toISOString().slice(0, 10)
    const issueYear = Number(issuedAt.slice(0, 4))

    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`jdev-crm:invoice-sequence:${issueYear}`}))`,
    )

    const existing = await tx
      .select({ invoiceNumber: invoices.invoiceNumber })
      .from(invoices)
      .where(
        and(
          isNotNull(invoices.invoiceNumber),
          like(invoices.invoiceNumber, `${issueYear}-%`),
        ),
      )
    const sequence = nextInvoiceSequence(
      existing.map((row) => row.invoiceNumber as string),
      issueYear,
    )
    const invoiceNumber = formatInvoiceNumber(issueYear, sequence)

    const updated = await tx
      .update(invoices)
      .set({ invoiceNumber, status: 'sent', issuedAt })
      .where(and(eq(invoices.id, id), eq(invoices.status, 'draft')))
      .returning()
    if (updated.length === 0) {
      throw new AppError(
        'domain',
        `invoice ${id} was sent by a concurrent operation`,
      )
    }
    return updated[0]
  })
}
