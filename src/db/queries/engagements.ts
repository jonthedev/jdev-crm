import { asc, desc, eq } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { engagements } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'

export async function listEngagements(clientId: number) {
  return getDb()
    .select()
    .from(engagements)
    .where(eq(engagements.clientId, clientId))
    .orderBy(desc(engagements.startedAt))
}

export async function listAllEngagements() {
  return getDb().select().from(engagements).orderBy(asc(engagements.clientId))
}

export async function getEngagement(id: number) {
  const rows = await getDb()
    .select()
    .from(engagements)
    .where(eq(engagements.id, id))
  if (rows.length === 0) {
    throw new AppError('not_found', `engagement ${id} does not exist`)
  }
  return rows[0]
}

export async function createEngagement(data: typeof engagements.$inferInsert) {
  const [row] = await getDb().insert(engagements).values(data).returning()
  return row
}

/**
 * ADR-017: engagement TERMS are immutable — a rate change or amendment is a
 * NEW engagement bounded by started_at/ended_at. The only mutable fields are
 * the term-boundary markers (ended_at, active).
 */
export async function closeEngagement(
  id: number,
  data: { endedAt?: string | null; active?: boolean },
) {
  const rows = await getDb()
    .update(engagements)
    .set(data)
    .where(eq(engagements.id, id))
    .returning()
  if (rows.length === 0) {
    throw new AppError('not_found', `engagement ${id} does not exist`)
  }
  return rows[0]
}

export async function deleteEngagement(id: number) {
  const rows = await getDb()
    .delete(engagements)
    .where(eq(engagements.id, id))
    .returning({ id: engagements.id })
  if (rows.length === 0) {
    throw new AppError('not_found', `engagement ${id} does not exist`)
  }
  return rows[0]
}
