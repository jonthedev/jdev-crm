import { and, asc, eq, gte, lte } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { hoursEntries } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'
import { billingPeriodEnd, billingPeriodStart } from '../../domain/hours.ts'

export async function listHours(
  engagementId: number,
  period?: { year: number; month: number },
) {
  const filters = [eq(hoursEntries.engagementId, engagementId)]
  if (period) {
    // Domain bounds — Feb/leap-year/30-day months are exact; a hardcoded
    // "-31" crashed Postgres on 2027-02-31 (found in review, 2026-12-30).
    filters.push(gte(hoursEntries.date, billingPeriodStart(period)))
    filters.push(lte(hoursEntries.date, billingPeriodEnd(period)))
  }
  return getDb()
    .select()
    .from(hoursEntries)
    .where(and(...filters))
    .orderBy(asc(hoursEntries.date))
}

export async function createHoursEntry(data: typeof hoursEntries.$inferInsert) {
  const [row] = await getDb().insert(hoursEntries).values(data).returning()
  return row
}

export async function deleteHoursEntry(id: number) {
  const rows = await getDb()
    .delete(hoursEntries)
    .where(eq(hoursEntries.id, id))
    .returning({ id: hoursEntries.id })
  if (rows.length === 0) {
    throw new AppError('not_found', `hours entry ${id} does not exist`)
  }
  return rows[0]
}
