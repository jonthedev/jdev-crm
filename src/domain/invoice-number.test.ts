import { describe, expect, it } from 'vitest'

import { formatInvoiceNumber, nextInvoiceSequence } from './invoice-number'

describe('formatInvoiceNumber — ADR-009: YYYY-NNN', () => {
  it.each([
    [2027, 1, '2027-001'],
    [2027, 42, '2027-042'],
    [2027, 999, '2027-999'],
    [2026, 12, '2026-012'],
  ])('formats %d / %d → %s', (year, sequence, expected) => {
    expect(formatInvoiceNumber(year, sequence)).toBe(expected)
  })

  it.each([
    [2027, 0],
    [2027, 1000], // NNN caps a year at 999 — rollover is a new-year concern, not a wider field
    [2027, -1],
    [2027, 1.5],
    [27, 1],
    [12345, 1],
  ])('rejects year %d / sequence %j', (year, sequence) => {
    expect(() => formatInvoiceNumber(year, sequence)).toThrow()
  })
})

describe('nextInvoiceSequence — gapless, per-year, books-defensive', () => {
  it('starts at 001 for a fresh year', () => {
    expect(nextInvoiceSequence([], 2027)).toBe(1)
  })

  it('continues after the highest assigned number', () => {
    expect(nextInvoiceSequence(['2027-001'], 2027)).toBe(2)
    expect(
      nextInvoiceSequence(['2027-001', '2027-002', '2027-003'], 2027),
    ).toBe(4)
    expect(nextInvoiceSequence(['2027-001', '2027-002'], 2027)).toBe(3) // mixed order, sorted walk
  })

  it('rejects other-year numbers outright — the caller filters by year', () => {
    expect(() => nextInvoiceSequence(['2026-912'], 2027)).toThrow(
      /corrupt invoice number/,
    )
  })

  it('throws on a detected gap — the books must be provably sequential', () => {
    expect(() => nextInvoiceSequence(['2027-001', '2027-003'], 2027)).toThrow(
      /gap detected/,
    )
    expect(() => nextInvoiceSequence(['2027-002'], 2027)).toThrow(
      /gap detected/,
    ) // missing 001
  })

  it('throws on foreign-year or malformed numbers — the caller filters by year', () => {
    expect(() => nextInvoiceSequence(['2026-001'], 2027)).toThrow(
      /corrupt invoice number/,
    )
    expect(() => nextInvoiceSequence(['2027-XXXX'], 2027)).toThrow(
      /corrupt invoice number/,
    )
    expect(() => nextInvoiceSequence(['garbage-001'], 2027)).toThrow(
      /corrupt invoice number/,
    )
  })

  it('rejects invalid years', () => {
    expect(() => nextInvoiceSequence([], 20270)).toThrow(/invoice year/)
  })
})
