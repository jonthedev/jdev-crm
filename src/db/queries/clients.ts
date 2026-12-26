import { asc, eq } from 'drizzle-orm'

import { getDb } from '../index.ts'
import { clients } from '../schema.ts'
import { AppError } from '../../functions/errors.ts'

export async function listClients() {
  return getDb().select().from(clients).orderBy(asc(clients.name))
}

export async function getClient(id: number) {
  const rows = await getDb().select().from(clients).where(eq(clients.id, id))
  if (rows.length === 0) {
    throw new AppError('not_found', `client ${id} does not exist`)
  }
  return rows[0]
}

export async function createClient(data: typeof clients.$inferInsert) {
  const [row] = await getDb().insert(clients).values(data).returning()
  return row
}

export async function updateClient(
  id: number,
  data: Partial<typeof clients.$inferInsert>,
) {
  const rows = await getDb()
    .update(clients)
    .set(data)
    .where(eq(clients.id, id))
    .returning()
  if (rows.length === 0) {
    throw new AppError('not_found', `client ${id} does not exist`)
  }
  return rows[0]
}

export async function deleteClient(id: number) {
  const rows = await getDb()
    .delete(clients)
    .where(eq(clients.id, id))
    .returning({ id: clients.id })
  if (rows.length === 0) {
    throw new AppError('not_found', `client ${id} does not exist`)
  }
  return rows[0]
}
