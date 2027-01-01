import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  integer,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

/**
 * The books — clients, engagements, hours, invoices, costs.
 *
 * Money is NUMERIC, never float (ADR-002). Enumerations pin the state the
 * domain reasons about: hours entries store intent only (ADR-012), invoices
 * carry their own lifecycle (ADR-009/013), and the day cap lives on the
 * client (ADR-014).
 */

export const clientStatusEnum = pgEnum('client_status', [
  'active',
  'inactive',
  'prospect',
])

export const rateTierEnum = pgEnum('rate_tier', ['relationship', 'market'])

export const hoursKindEnum = pgEnum('hours_kind', ['billable', 'gift'])

export const invoiceKindEnum = pgEnum('invoice_kind', ['invoice', 'credit'])

export const invoiceStatusEnum = pgEnum('invoice_status', [
  'draft',
  'sent',
  'paid',
])

export const invoiceLineKindEnum = pgEnum('invoice_line_kind', [
  'retainer',
  'overflow',
  // Named per GLOSSARY — the value itself states the guardrail: only costs with
  // reimbursable = true may become invoice lines (architect review, stage C).
  'reimbursable_cost',
])

export const vatRegimeEnum = pgEnum('vat_regime', [
  'nl_21',
  'eu_reverse_charge',
  'non_eu_zero',
])

export const costCategoryEnum = pgEnum('cost_category', [
  'tooling',
  'hosting',
  'hardware/homelab',
  'education',
  'other',
])

export const clients = pgTable('clients', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  status: clientStatusEnum('status').notNull(),
  /** Display/filter label only — never an input to money math (ADR-014). */
  rateTier: rateTierEnum('rate_tier').notNull(),
  /** Day cap: max client-days per week, across all this client's engagements (ADR-014). */
  maxDaysPerWeek: integer('max_days_per_week').notNull(),
  /** EU B2B reverse-charge clients only (ADR-009) — printed on their invoices. */
  vatId: text('vat_id'),
  /** ISO 3166-1 alpha-2 — drives the VAT regime derivation at generation time (ADR-016). */
  country: text('country').notNull(),
  /** Dutch invoices must state the buyer's name and address (ADR-016). PROVISIONAL shape — revisit at the print stage. */
  address: text('address').notNull(),
  currency: text('currency').notNull(),
  notes: text('notes'),
})

export const engagements = pgTable('engagements', {
  id: serial('id').primaryKey(),
  clientId: integer('client_id')
    .notNull()
    .references(() => clients.id, { onDelete: 'restrict' }),
  /** Flat monthly retainer; sprint-only engagements leave this NULL. */
  retainerAmount: numeric('retainer_amount', { precision: 12, scale: 2 }),
  /** Hours the retainer covers each month; NULL without a retainer. */
  coveredHoursMo: integer('covered_hours_mo'),
  /** Overflow is priced at the single rate chosen at signing — no tier logic exists (ADR-017, Q8 closed). */
  overflowRate: numeric('overflow_rate', { precision: 12, scale: 2 }).notNull(),
  currency: text('currency').notNull(),
  active: boolean('active').notNull().default(true),
  startedAt: date('started_at').notNull(),
  endedAt: date('ended_at'),
})

export const hoursEntries = pgTable(
  'hours_entries',
  {
    id: serial('id').primaryKey(),
    engagementId: integer('engagement_id')
      .notNull()
      .references(() => engagements.id, { onDelete: 'restrict' }),
    date: date('date').notNull(),
    hours: numeric('hours', { precision: 6, scale: 2 }).notNull(),
    /** Intent only — retainer-vs-overflow is computed, never stored (ADR-012). */
    kind: hoursKindEnum('kind').notNull(),
    note: text('note'),
  },
  (table) => [
    check('hours_entries_positive', sql`(${table.hours} > 0)`),
    check('hours_entries_hours_max', sql`(${table.hours} <= 24)`),
  ],
)

export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    clientId: integer('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    /** The month being billed — the month the work was done (ADR-013). */
    billingPeriod: date('billing_period').notNull(),
    /** NULL while a draft; assigned transactionally at draft → sent (ADR-009). */
    invoiceNumber: text('invoice_number').unique(),
    status: invoiceStatusEnum('status').notNull().default('draft'),
    /** Factuurdatum — set in the same transaction as invoiceNumber (ADR-013). */
    issuedAt: date('issued_at'),
    paidAt: date('paid_at'),
    kind: invoiceKindEnum('kind').notNull().default('invoice'),
    /** Credit invoices reference the original; sent invoices are never deleted (ADR-009/013). */
    correctsInvoiceId: integer('corrects_invoice_id').references(
      (): AnyPgColumn => invoices.id,
      { onDelete: 'restrict' },
    ),
    currency: text('currency').notNull(),
    vatRate: numeric('vat_rate', { precision: 5, scale: 2 })
      .notNull()
      .default('21.00'),
    /** BTW treatment snapshotted at generation — history never shifts with client changes (ADR-016). */
    vatRegime: vatRegimeEnum('vat_regime').notNull(),
    /** Drafts carry no totals until generated; totals freeze when the invoice is sent. */
    totalExVat: numeric('total_ex_vat', { precision: 12, scale: 2 }),
    vat: numeric('vat', { precision: 12, scale: 2 }),
    total: numeric('total', { precision: 12, scale: 2 }),
  },
  (table) => [
    // One sent/paid invoice per client per billing period; drafts and credits stay regenerable (ADR-013).
    uniqueIndex('invoices_client_period_sent_unique')
      .on(table.clientId, table.billingPeriod)
      .where(sql`kind = 'invoice' and status in ('sent', 'paid')`),
    // Biconditional: a credit must reference its original; a plain invoice must not (ADR-009/013).
    check(
      'invoices_credit_matches_reference',
      sql`((kind = 'credit') = (corrects_invoice_id is not null))`,
    ),
    // The double-billing guard keys on billing_period — normalize it to the first of the month (ADR-013).
    check(
      'invoices_billing_period_first_of_month',
      sql`(billing_period = (date_trunc('month', billing_period))::date)`,
    ),
    // Totals must agree with their parts whenever they exist; NULL components (drafts) pass.
    check('invoices_total_consistent', sql`(total = total_ex_vat + vat)`),
  ],
)

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: serial('id').primaryKey(),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    /** Snapshot of the computed classification at generation time (ADR-012). */
    kind: invoiceLineKindEnum('kind').notNull(),
    /** Retainer lines bill flat — hours and rate are NULL; overflow lines carry both. */
    hours: numeric('hours', { precision: 6, scale: 2 }),
    rate: numeric('rate', { precision: 12, scale: 2 }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    /** Set on reimbursable_cost lines — one line per cost, ever (ADR-007, no double billing). */
    costId: integer('cost_id').references(() => costs.id, {
      onDelete: 'restrict',
    }),
  },
  (table) => [
    // Overflow lines must carry the hours and rate they were billed at.
    check(
      'invoice_lines_overflow_carries_hours_and_rate',
      sql`((kind <> 'overflow') or ((hours is not null) and (rate is not null)))`,
    ),
    // A cost surfaces on at most one invoice line, ever (ADR-007).
    uniqueIndex('invoice_lines_cost_id_unique')
      .on(table.costId)
      .where(sql`cost_id is not null`),
  ],
)

export const costs = pgTable('costs', {
  id: serial('id').primaryKey(),
  date: date('date').notNull(),
  description: text('description').notNull(),
  category: costCategoryEnum('category').notNull(),
  amountExVat: numeric('amount_ex_vat', { precision: 12, scale: 2 }).notNull(),
  vat: numeric('vat', { precision: 12, scale: 2 }).notNull(),
  /** true = non-EU reverse-charge purchase → 4a self-assessment + 5b reclaim (ADR-022). */
  reverseCharge: boolean('reverse_charge').notNull().default(false),
  /** NULL = business expense feeding the tax picture; set = reimbursable to that client (ADR-007). */
  clientId: integer('client_id').references(() => clients.id, {
    onDelete: 'restrict',
  }),
  reimbursable: boolean('reimbursable').notNull().default(false),
  receiptRef: text('receipt_ref'),
})
