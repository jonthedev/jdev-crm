/**
 * Invoice server functions — draft creation (assembly at the boundary) and
 * the draft → sent transaction (gapless numbering, ADR-009).
 * Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import {
  NothingToInvoiceError,
  assembleInvoice,
} from '../domain/invoice-assembly.ts'
import { formatMoney, parseMoney } from '../domain/money.ts'
import { DEFAULT_SET_ASIDE_PCT, setAside } from '../domain/set-aside.ts'
import {
  invoiceDraftCreateSchema,
  invoiceRecordSentSchema,
  invoiceSendSchema,
  markInvoicePaidSchema,
  clientIdQuerySchema,
  passInput,
} from './schemas.ts'
import { AppError, toResult } from './errors.ts'
import {
  createDraftInvoice,
  deleteInvoiceDraft,
  getInvoice,
  listDraftablePeriods,
  listInvoices,
  markInvoicePaid,
  recordInvoiceSent,
  sendInvoice,
} from '../db/queries/invoices.ts'
import { getClient } from '../db/queries/clients.ts'
import { getEngagement } from '../db/queries/engagements.ts'
import { listHours } from '../db/queries/hours.ts'
import { listUnbilledReimbursableCosts } from '../db/queries/costs.ts'

/**
 * Earnings view (ADR-019): the set-aside approximation on revenue ex VAT —
 * labeled, never a tax filing (AGENTS.md money rules). Computed at the
 * boundary so the UI renders totals and never computes them.
 */
function withEarnings<T extends { totalExVat: string | null }>(
  invoice: T,
): T & {
  setAsidePct: number
  setAside: string
  netAfterSetAside: string
} {
  if (invoice.totalExVat === null) {
    throw new AppError('internal', 'invoice carries no totals')
  }
  const setAsideAmount = setAside(invoice.totalExVat)
  return {
    ...invoice,
    setAsidePct: DEFAULT_SET_ASIDE_PCT,
    setAside: setAsideAmount,
    netAfterSetAside: formatMoney(
      parseMoney(invoice.totalExVat) - parseMoney(setAsideAmount),
    ),
  }
}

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

      let draft
      try {
        draft = assembleInvoice({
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
      } catch (error) {
        // Expected refusal (wrong period, nothing billable) — surface the real
        // message as `domain`, not the vague `internal` default.
        if (error instanceof NothingToInvoiceError) {
          throw new AppError('domain', error.message)
        }
        throw error
      }
      return withEarnings(await createDraftInvoice(draft))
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
      return withEarnings(await getInvoice(invoiceId))
    }),
  )

/**
 * Lane B (ADR-019): the draft was invoiced in Wise — record its number of
 * record and issue date. Duplicate Wise numbers refuse as `conflict` (the
 * unique index); re-recording a sent invoice refuses as `domain`.
 */
export const recordInvoiceSentFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = invoiceRecordSentSchema.parse(data)
      return recordInvoiceSent(
        input.invoiceId,
        input.invoiceNumber,
        input.issuedAt,
      )
    }),
  )

/** Paid when the money lands — only from sent, per the status flow. */
export const markInvoicePaidFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = markInvoicePaidSchema.parse(data)
      return markInvoicePaid(input.invoiceId, input.paidAt)
    }),
  )

/**
 * The "what's unbilled" read (flow pass): per engagement, the months holding
 * billable hours and whether that client+period is already invoiced. Cache
 * key `['invoices', 'draftable']` — covered by every `['invoices']` prefix
 * invalidation in the map.
 */
export const listDraftablePeriodsFn = createServerFn({
  method: 'GET',
}).handler(() => toResult(listDraftablePeriods))

/** Drafts are working documents — deletable until sent (ADR-009). */
export const deleteInvoiceDraftFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = invoiceSendSchema.parse(data)
      return deleteInvoiceDraft(input.invoiceId)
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
