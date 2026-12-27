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

export async function updateCost(
  id: number,
  data: Partial<typeof costs.$inferInsert>,
) {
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
  const rows = await getDb()
    .delete(costs)
    .where(eq(costs.id, id))
    .returning({ id: costs.id })
  if (rows.length === 0) {
    throw new AppError('not_found', `cost ${id} does not exist`)
  }
  return rows[0]
}
