import { and, asc, eq, gte, lte } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { hoursEntries } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'

export async function listHours(
  engagementId: number,
  period?: { year: number; month: number },
) {
  const filters = [eq(hoursEntries.engagementId, engagementId)]
  if (period) {
    const month = String(period.month).padStart(2, '0')
    filters.push(gte(hoursEntries.date, `${period.year}-${month}-01`))
    filters.push(lte(hoursEntries.date, `${period.year}-${month}-31`))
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
