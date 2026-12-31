import { and, asc, eq, isNull } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { costs, invoiceLines } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'

export async function listCosts(clientId?: number) {
  const base = getDb().select().from(costs)
  return clientId === undefined
    ? base.orderBy(asc(costs.date))
    : base.where(eq(costs.clientId, clientId)).orderBy(asc(costs.date))
}

/**
 * Reimbursable costs for a client that have never surfaced on an invoice line
 * (ADR-007 — the anti-join against invoice_lines.cost_id IS the no-double-
 * billing guarantee, enforced again by the partial unique index).
 */
export async function listUnbilledReimbursableCosts(clientId: number) {
  return getDb()
    .select({ costId: costs.id, amount: costs.amountExVat })
    .from(costs)
    .leftJoin(invoiceLines, eq(invoiceLines.costId, costs.id))
    .where(
      and(
        eq(costs.clientId, clientId),
        eq(costs.reimbursable, true),
        isNull(invoiceLines.id),
      ),
    )
    .orderBy(asc(costs.date))
}

export async function createCost(data: typeof costs.$inferInsert) {
  const [row] = await getDb().insert(costs).values(data).returning()
  return row
}

/**
 * Billed costs are immutable (ADR-007/018): a cost that has surfaced on an
 * invoice line cannot be edited or deleted — the invoice's snapshot and the
 * ledger must never diverge. Corrections are a credit invoice + a new cost
 * record.
 */
async function assertCostNotBilled(id: number): Promise<void> {
  const linked = await getDb()
    .select({ invoiceId: invoiceLines.invoiceId })
    .from(invoiceLines)
    .where(eq(invoiceLines.costId, id))
    .limit(1)
  if (linked.length > 0) {
    throw new AppError(
      'domain',
      'this cost is already invoiced — billed costs cannot be edited or deleted (ADR-007/018); corrections are a credit invoice + a new cost record',
    )
  }
}

export async function updateCost(
  id: number,
  data: Partial<typeof costs.$inferInsert>,
) {
  await assertCostNotBilled(id)
  const rows = await getDb()
    .update(costs)
    .set(data)
    .where(eq(costs.id, id))
    .returning()
  if (rows.length === 0) {
    throw new AppError('not_found', `cost ${id} does not exist`)
  }
  return rows[0]
}

export async function deleteCost(id: number) {
  await assertCostNotBilled(id)
  const rows = await getDb()
    .delete(costs)
    .where(eq(costs.id, id))
    .returning({ id: costs.id })
  if (rows.length === 0) {
    throw new AppError('not_found', `cost ${id} does not exist`)
  }
  return rows[0]
}
