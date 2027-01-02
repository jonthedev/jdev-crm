/**
 * Vat-aangifte prep server function. Contract: docs/server-functions.md.
 *
 * Read-only (ADR-022): every figure, bucket, and warning is computed by the
 * money-reviewed domain module — this boundary only fetches the quarter's
 * rows and delegates. The filing itself stays human.
 */

import { createServerFn } from '@tanstack/react-start'

import { passInput, vatSummaryQuerySchema } from './schemas.ts'
import { toResult } from './errors.ts'
import { listVatCosts, listVatInvoices } from '../db/queries/vat-aangifte.ts'
import { quarterVatSummary } from '../domain/vat-aangifte.ts'

export const getQuarterVatSummaryFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { year, quarter } = vatSummaryQuerySchema.parse(data)
      // zod bounds the quarter to 1..4; the domain re-validates at its boundary.
      const summaryQuarter = { year, quarter: quarter as 1 | 2 | 3 | 4 }
      const invoiceRows = await listVatInvoices(summaryQuarter)
      const costRows = await listVatCosts(summaryQuarter)
      return quarterVatSummary(invoiceRows, costRows, summaryQuarter)
    }),
  )
