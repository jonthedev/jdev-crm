/**
 * Invoice number assignment — ADR-009: Dutch factuureisen demand sequential,
 * gap-free, unique numbers (`YYYY-NNN`), assigned transactionally at the
 * draft → sent transition. These are the pure building blocks; the
 * transactional wiring (max+1 under a row lock, retry on unique violation) is
 * Stage 4's server function and is smoke-tested against the real DB.
 *
 * The pure logic is defensive about the books: a detected GAP in an existing
 * year sequence throws — gaps mean corruption, and numbering continues only
 * from a provably intact sequence.
 *
 * Pure per ADR-010.
 */

const NUMBER_PATTERN = /^(\d{4})-(\d{3})$/

/** `2027` + `3` → `2027-003`. The NNN format caps a year at 999 invoices. */
export function formatInvoiceNumber(year: number, sequence: number): string {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new Error(`invalid invoice year: ${JSON.stringify(year)}`)
  }
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999) {
    throw new Error(
      `invoice sequence outside NNN format: ${JSON.stringify(sequence)}`,
    )
  }
  return `${year}-${String(sequence).padStart(3, '0')}`
}

/**
 * Next sequence for `year`, given the invoice numbers already assigned to sent
 * invoices of that year. Throws on malformed stored numbers or a detected gap
 * — the books must be provably sequential before a number is minted.
 */
/**
 * Next sequence for `year`, given the numbers already assigned to sent
 * invoices of that year (the caller filters by year — the SQL query does).
 * Contract: EVERY value here must be a valid `YYYY-NNN` for this year; a
 * malformed or foreign-year value is books corruption and throws, a detected
 * gap throws — numbers are minted only from a provably sequential sequence.
 */
export function nextInvoiceSequence(existing: string[], year: number): number {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new Error(`invalid invoice year: ${JSON.stringify(year)}`)
  }
  let expected = 0
  let highest = 0
  const numbers = [...existing].sort()
  for (const value of numbers) {
    const match = NUMBER_PATTERN.exec(value)
    if (match === null || match[1] !== String(year)) {
      throw new Error(
        `corrupt invoice number in the ${year} books: ${JSON.stringify(value)}`,
      )
    }
    const sequence = Number(match[2])
    if (!Number.isInteger(sequence) || sequence < 1) {
      throw new Error(
        `corrupt invoice number in the books: ${JSON.stringify(value)}`,
      )
    }
    if (sequence !== expected + 1) {
      throw new Error(
        `gap detected in ${year} invoice sequence: expected ${year}-${String(expected + 1).padStart(3, '0')}, found ${JSON.stringify(value)}`,
      )
    }
    expected = sequence
    highest = sequence
  }
  return highest + 1
}
