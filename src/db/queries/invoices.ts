import { and, asc, desc, eq, isNotNull, like, sql } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { clients, invoiceLines, invoices } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'
import {
  formatInvoiceNumber,
  nextInvoiceSequence,
} from '../../domain/invoice-number.ts'
import type { InvoiceDraft } from '../../domain/invoice-assembly.ts'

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
  const lines = await getDb()
    .select()
    .from(invoiceLines)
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
 * Draft → sent: the gapless number assignment (ADR-009), inside one
 * transaction. An advisory transaction lock keyed by the issue year
 * serializes concurrent senders without a counter table; numbers are minted
 * from the provably-sequential existing set (`nextInvoiceSequence` throws on
 * gaps/corruption); a second guard re-checks status inside the UPDATE.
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
