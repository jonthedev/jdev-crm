/**
 * Invoice server functions — draft creation (assembly at the boundary) and
 * the draft → sent transaction (gapless numbering, ADR-009).
 * Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import { assembleInvoice } from '../domain/invoice-assembly.ts'
import {
  invoiceDraftCreateSchema,
  invoiceSendSchema,
  clientIdQuerySchema,
  passInput,
} from './schemas.ts'
import { AppError, toResult } from './errors.ts'
import {
  createDraftInvoice,
  getInvoice,
  listInvoices,
  sendInvoice,
} from '../db/queries/invoices.ts'
import { getClient } from '../db/queries/clients.ts'
import { getEngagement } from '../db/queries/engagements.ts'
import { listHours } from '../db/queries/hours.ts'
import { listUnbilledReimbursableCosts } from '../db/queries/costs.ts'

/**
 * Assemble + persist a draft. The client never supplies amounts: hours,
 * retainer/overflow rates, and reimbursable-cost amounts are loaded from the
 * books; the UI renders whatever totals come back.
 */
export const createInvoiceDraftFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = invoiceDraftCreateSchema.parse(data)

      const client = await getClient(input.clientId)
      const engagement = await getEngagement(input.engagementId)
      if (engagement.clientId !== client.id) {
        throw new AppError(
          'domain',
          'engagement does not belong to this client',
        )
      }
      const hoursEntries = await listHours(engagement.id, {
        year: input.year,
        month: input.month,
      })
      const unbilledCosts = await listUnbilledReimbursableCosts(client.id)

      const draft = assembleInvoice({
        clientId: client.id,
        client: { country: client.country, vatId: client.vatId },
        engagement: {
          retainerAmount: engagement.retainerAmount,
          coveredHoursMo: engagement.coveredHoursMo,
          overflowRate: engagement.overflowRate,
          currency: engagement.currency,
        },
        period: { year: input.year, month: input.month },
        hoursEntries: hoursEntries.map((entry) => ({
          date: entry.date,
          hours: entry.hours,
          kind: entry.kind,
        })),
        reimbursableCosts: unbilledCosts,
      })
      return createDraftInvoice(draft)
    }),
  )

export const listInvoicesFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { clientId } = clientIdQuerySchema.parse(data)
      return listInvoices(clientId)
    }),
  )

export const getInvoiceFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { invoiceId } = invoiceSendSchema.parse(data)
      return getInvoice(invoiceId)
    }),
  )

/**
 * Draft → sent: gapless number minted transactionally (ADR-009), factuurdatum
 * = send date. Immutable once sent — corrections are credit invoices.
 */
export const sendInvoiceFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { invoiceId } = invoiceSendSchema.parse(data)
      return sendInvoice(invoiceId)
    }),
  )
