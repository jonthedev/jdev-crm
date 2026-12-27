/**
 * Drizzle client — lazy singleton. The URL is read at first use, never at
 * import, so builds and tests never require a live database (CI has none —
 * deliberate). Server functions and queries call getDb(); nothing else
 * touches this module (AGENTS.md: the UI never imports src/db).
 */

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import * as schema from './schema.ts'

function createDb(databaseUrl: string) {
  return drizzle(postgres(databaseUrl), { schema })
}

export type Db = ReturnType<typeof createDb>

let client: Db | null = null

export function getDb(): Db {
  if (client === null) {
    const databaseUrl = process.env.DATABASE_URL
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is not set — copy .env.example to .env')
    }
    client = createDb(databaseUrl)
  }
  return client
}
