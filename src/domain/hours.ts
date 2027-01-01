/**
 * Hours classification — ADR-012: entries store intent only (`billable` |
 * `gift`); retainer-vs-overflow is COMPUTED here at read/invoice time, never
 * stored. Covered hours are consumed in date order within the billing period.
 * Gifts are logged honestly but sit outside the billing pipeline: they are
 * never billed and never consume covered hours (semantic choice flagged to the
 * architect in the Stage 2 report).
 *
 * Pure per ADR-010: JSON-serializable in/out, no DB, no HTTP, no env.
 */

import { formatMoney, parseMoney, sumMoney } from './money.ts'
import type { Money } from './money.ts'

export interface HoursEntry {
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  hours: Money
  kind: 'billable' | 'gift'
}

/** The slice of engagement terms classification needs — the rest of the row stays at the boundary. */
export interface EngagementHoursTerms {
  /** Monthly hours the retainer covers; NULL on pay-as-you-go engagements. */
  coveredHoursMo: number | null
}

export interface BillingPeriod {
  /** Calendar month the work was done in (the Billing Period, GLOSSARY). */
  year: number
  month: number
}

export type HourClassification = 'covered' | 'overflow' | 'gift'

/**
 * Hours dated outside the engagement term — a user-facing refusal, mapped to
 * the `domain` code at the boundary (same pattern as NothingToInvoiceError).
 */
export class HoursOutsideTermError extends Error {}

/** The engagement's term bounds — ADR-017: terms are immutable, entries must respect them. */
export interface EngagementTerm {
  /** ISO date, `YYYY-MM-DD` — the term's opening bound. */
  startedAt: string
  /** ISO date, or null while the engagement runs open. */
  endedAt: string | null
}

/** Hours belong inside the engagement's term — before start / after end is a bookkeeping error. */
export function assertHoursWithinTerm(
  date: string,
  term: EngagementTerm,
): void {
  assertValidDate(date)
  assertValidDate(term.startedAt)
  if (term.endedAt !== null) {
    assertValidDate(term.endedAt)
  }
  if (date < term.startedAt) {
    throw new HoursOutsideTermError(
      `hours date ${date} precedes the engagement start ${term.startedAt}`,
    )
  }
  if (term.endedAt !== null && date > term.endedAt) {
    throw new HoursOutsideTermError(
      `hours date ${date} follows the engagement end ${term.endedAt}`,
    )
  }
}

export interface MonthHours {
  year: number
  month: number
  /** Sum of BILLABLE hours — gifts are logged but never bill (ADR-012). */
  hours: Money
}

/** Billable hours grouped by calendar month, oldest first — the draftable-period read (ADR-013). */
export function billableHoursByMonth(entries: HoursEntry[]): MonthHours[] {
  const centsByMonth = new Map<string, number>()
  for (const entry of entries) {
    assertValidDate(entry.date)
    const hoursCents = parseMoney(entry.hours)
    if (hoursCents <= 0) {
      throw new Error(
        `hours must be positive on ${entry.date}: ${JSON.stringify(entry.hours)}`,
      )
    }
    if (entry.kind !== 'billable') {
      continue
    }
    const key = entry.date.slice(0, 7)
    centsByMonth.set(key, (centsByMonth.get(key) ?? 0) + hoursCents)
  }
  return [...centsByMonth.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, cents]) => ({
      year: Number(key.slice(0, 4)),
      month: Number(key.slice(5, 7)),
      hours: formatMoney(cents),
    }))
}

export interface ClassifiedEntry {
  date: string
  hours: Money
  kind: 'billable' | 'gift'
  classification: HourClassification
}

export interface HoursClassification {
  /** In-period entries in date order; an entry spanning the covered/overflow boundary is split in two. */
  entries: ClassifiedEntry[]
  /** Entries outside the billing period — surfaced, never silently dropped (AGENTS.md: errors are observable). */
  excluded: HoursEntry[]
  coveredHours: Money
  overflowHours: Money
  giftHours: Money
  /** Covered hours left unspent after consumption in date order. */
  remainingCoveredHours: Money
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function assertValidDate(date: string): void {
  if (
    !DATE_PATTERN.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00Z`))
  ) {
    throw new Error(`invalid entry date: ${JSON.stringify(date)}`)
  }
}

function periodBounds(period: BillingPeriod): { start: string; end: string } {
  if (
    !Number.isInteger(period.year) ||
    !Number.isInteger(period.month) ||
    period.month < 1 ||
    period.month > 12
  ) {
    throw new Error(`invalid billing period: ${JSON.stringify(period)}`)
  }
  const month = String(period.month).padStart(2, '0')
  const start = `${period.year}-${month}-01`
  const lastDay = new Date(Date.UTC(period.year, period.month, 0)).getUTCDate()
  return {
    start,
    end: `${period.year}-${month}-${String(lastDay).padStart(2, '0')}`,
  }
}

/** The normalized billing period start — `YYYY-MM-01` (invoices.billing_period, ADR-013). */
export function billingPeriodStart(period: BillingPeriod): string {
  return periodBounds(period).start
}

/** The true last day of the period month — Feb/leap-year/30-day safe (queries use this, never a hardcoded `-31`). */
export function billingPeriodEnd(period: BillingPeriod): string {
  return periodBounds(period).end
}

export function classifyHours(
  entries: HoursEntry[],
  engagement: EngagementHoursTerms,
  period: BillingPeriod,
): HoursClassification {
  const { start, end } = periodBounds(period)

  const coveredHoursMo = engagement.coveredHoursMo
  if (
    coveredHoursMo !== null &&
    (!Number.isInteger(coveredHoursMo) || coveredHoursMo < 0)
  ) {
    throw new Error(`invalid covered hours: ${JSON.stringify(coveredHoursMo)}`)
  }

  const excluded: HoursEntry[] = []
  const inPeriod: HoursEntry[] = []
  for (const entry of entries) {
    assertValidDate(entry.date)
    if (entry.date >= start && entry.date <= end) {
      inPeriod.push(entry)
    } else {
      excluded.push(entry)
    }
  }
  inPeriod.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  const rows: ClassifiedEntry[] = []
  const giftCents: number[] = []
  const coveredCents: number[] = []
  const overflowCents: number[] = []
  let remaining = coveredHoursMo === null ? 0 : coveredHoursMo * 100

  for (const entry of inPeriod) {
    const hoursCents = parseMoney(entry.hours)
    if (hoursCents <= 0) {
      throw new Error(
        `hours must be positive on ${entry.date}: ${JSON.stringify(entry.hours)}`,
      )
    }
    if (entry.kind === 'gift') {
      giftCents.push(hoursCents)
      rows.push({
        date: entry.date,
        hours: entry.hours,
        kind: 'gift',
        classification: 'gift',
      })
      continue
    }
    const coveredUsed = Math.min(remaining, hoursCents)
    const overflowUsed = hoursCents - coveredUsed
    remaining -= coveredUsed
    if (coveredUsed > 0) {
      coveredCents.push(coveredUsed)
      rows.push({
        date: entry.date,
        hours: formatMoney(coveredUsed),
        kind: 'billable',
        classification: 'covered',
      })
    }
    if (overflowUsed > 0) {
      overflowCents.push(overflowUsed)
      rows.push({
        date: entry.date,
        hours: formatMoney(overflowUsed),
        kind: 'billable',
        classification: 'overflow',
      })
    }
  }

  return {
    entries: rows,
    excluded,
    coveredHours: formatMoney(sumMoney(coveredCents)),
    overflowHours: formatMoney(sumMoney(overflowCents)),
    giftHours: formatMoney(sumMoney(giftCents)),
    remainingCoveredHours: formatMoney(remaining),
  }
}
