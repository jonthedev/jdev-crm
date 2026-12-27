import { describe, expect, it } from 'vitest'

import {
  clients,
  costs,
  engagements,
  hoursEntries,
  invoiceLines,
  invoices,
} from './schema'

/**
 * Smoke test for the CI gate's `test` step: pure schema import, no database.
 * The money rules themselves get table-driven tests in src/domain (ADR-004/006).
 */
describe('the books schema', () => {
  const tables = {
    clients,
    engagements,
    hoursEntries,
    invoices,
    invoiceLines,
    costs,
  }

  it.each(Object.keys(tables) as Array<keyof typeof tables>)(
    'exports %s',
    (name) => {
      expect(tables[name]).toBeDefined()
    },
  )

  it('exposes exactly the six tables of the books', () => {
    expect(Object.keys(tables).sort()).toEqual([
      'clients',
      'costs',
      'engagements',
      'hoursEntries',
      'invoiceLines',
      'invoices',
    ])
  })
})
