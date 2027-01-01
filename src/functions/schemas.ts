/**
 * Input validation schemas — the boundary contract (AGENTS.md: parse, don't
 * assume). Each server function parses its payload with exactly one of these;
 * the schemas ARE the documented input contract (see docs/server-functions.md).
 *
 * Money/date formats mirror the DB column discipline: decimal strings ≤ 2dp,
 * ISO dates. No coercion — garbage in, typed `validation` error out.
 */

import { z } from 'zod'

export const moneySchema = z
  .string()
  .regex(
    /^-?\d+(\.\d{1,2})?$/,
    'money must be a decimal string with at most 2 decimals',
  )
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be formatted YYYY-MM-DD')

// ---- clients ----

export const clientCreateSchema = z.object({
  name: z.string().min(1, 'name is required'),
  status: z.enum(['active', 'inactive', 'prospect']),
  rateTier: z.enum(['relationship', 'market']),
  maxDaysPerWeek: z.number().int().min(1).max(7),
  vatId: z.string().min(1).nullish(),
  country: z.string().length(2),
  address: z.string().min(1, 'address is required (print requirement)'),
  currency: z.string().length(3),
  notes: z.string().nullish(),
})

export const clientUpdateSchema = clientCreateSchema.partial().extend({
  id: z.number().int(),
})

export const idSchema = z.object({ id: z.number().int() })

// ---- engagements ----

export const engagementCreateSchema = z.object({
  clientId: z.number().int(),
  retainerAmount: moneySchema.nullish(),
  coveredHoursMo: z.number().int().min(1).nullish(),
  overflowRate: moneySchema,
  currency: z.string().length(3),
  startedAt: isoDateSchema,
  endedAt: isoDateSchema.nullish(),
})

/** ADR-017: engagement terms are immutable — updates may only close/flag a term. */
export const engagementUpdateSchema = z.object({
  id: z.number().int(),
  endedAt: isoDateSchema.nullish(),
  active: z.boolean(),
})

// ---- hours ----

export const hoursEntryCreateSchema = z.object({
  engagementId: z.number().int(),
  date: isoDateSchema,
  // boundary rule + DB CHECKs (hours_entries_positive,
  // hours_entries_hours_max): must be > 0 and ≤ 24 — there are only 24
  // hours in a day; a week of work is per-day entries, not one big entry
  hours: moneySchema
    .refine((value) => Number(value) > 0, 'hours must be positive')
    .refine(
      (value) => Number(value) <= 24,
      'hours must be at most 24 in a day',
    ),
  kind: z.enum(['billable', 'gift']),
  note: z.string().nullish(),
})

export const hoursListSchema = z.object({
  engagementId: z.number().int(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
})

export const idOnlyDeleteSchema = z.object({ id: z.number().int() })

// ---- costs ----

export const costCreateSchema = z.object({
  date: isoDateSchema,
  description: z.string().min(1),
  category: z.enum([
    'tooling',
    'hosting',
    'hardware/homelab',
    'education',
    'other',
  ]),
  amountExVat: moneySchema,
  vat: moneySchema,
  /** Non-EU reverse-charge purchase → 4a self-assessment (ADR-022). Defaults false so callers written before the flag stay valid (expand-only contract). */
  reverseCharge: z.boolean().default(false),
  clientId: z.number().int().nullish(),
  reimbursable: z.boolean(),
  receiptRef: z.string().nullish(),
})

export const costUpdateSchema = costCreateSchema.partial().extend({
  id: z.number().int(),
})

// ---- invoices ----

export const invoiceDraftCreateSchema = z.object({
  clientId: z.number().int(),
  engagementId: z.number().int(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
})

export const invoiceSendSchema = z.object({
  invoiceId: z.number().int(),
})

/** Lane B (ADR-019): the Wise invoice number of record + its issue date. */
export const invoiceRecordSentSchema = z.object({
  invoiceId: z.number().int(),
  invoiceNumber: z.string().min(1),
  issuedAt: isoDateSchema,
})

export const markInvoicePaidSchema = z.object({
  invoiceId: z.number().int(),
  paidAt: isoDateSchema,
})

// ---- vat summary ----

/** ADR-022: the quarterly aangifte prep read — which return to prepare. */
export const vatSummaryQuerySchema = z.object({
  year: z.number().int(),
  quarter: z.number().int().min(1).max(4),
})

export const clientIdQuerySchema = z.object({
  clientId: z.number().int().optional(),
})

/**
 * TanStack Start types a server function's input as `undefined` unless a
 * validator is attached. Our envelope contract parses INSIDE the handler (so
 * zod failures return the error envelope instead of throwing), which needs an
 * untyped passthrough — the real zod schemas stay the documented contract.
 */
export const passInput = (input: unknown) => input
