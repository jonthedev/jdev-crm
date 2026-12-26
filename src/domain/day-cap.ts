/**
 * Day cap — ADR-014: the cap lives on the client and counts Client-Days, a
 * calendar day with work for that client across all their engagements. The
 * week is Monday–Sunday (GLOSSARY Client-Day / Day Cap).
 *
 * Behavior: `ok` below the cap, `warn` exactly at the cap, `reject` beyond.
 * Pure per ADR-010.
 */

import { parseMoney } from './money.ts'
import type { Money } from './money.ts'

export interface DayWork {
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  hours: Money
}

export type DayCapStatus = 'ok' | 'warn' | 'reject'

export interface DayCapResult {
  status: DayCapStatus
  /** Distinct days worked, Monday–Sunday. */
  clientDays: number
  workedDates: string[]
  /** Monday opening the week every worked date belongs to. */
  weekStart: string
  cap: number
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Monday that opens the week containing `date` (UTC arithmetic on ISO dates). */
function mondayOf(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`)
  const weekday = parsed.getUTCDay()
  const monday = new Date(parsed)
  monday.setUTCDate(parsed.getUTCDate() - ((weekday + 6) % 7))
  return monday.toISOString().slice(0, 10)
}

export function checkDayCap(week: DayWork[], cap: number): DayCapResult {
  if (!Number.isInteger(cap) || cap < 0) {
    throw new Error(`invalid day cap: ${JSON.stringify(cap)}`)
  }

  const workedDates = new Set<string>()
  let weekStart: string | null = null

  for (const day of week) {
    if (
      !DATE_PATTERN.test(day.date) ||
      Number.isNaN(Date.parse(`${day.date}T00:00:00Z`))
    ) {
      throw new Error(`invalid work date: ${JSON.stringify(day.date)}`)
    }
    if (parseMoney(day.hours) <= 0) {
      // Consistent with hours.ts: invalid data throws, never skips (architect stage-2 review).
      throw new Error(
        `hours must be positive on ${day.date}: ${JSON.stringify(day.hours)}`,
      )
    }
    const monday = mondayOf(day.date)
    if (weekStart === null) {
      weekStart = monday
    } else if (monday !== weekStart) {
      throw new Error(
        `work week spans multiple weeks: ${JSON.stringify(day.date)} is outside ${weekStart}`,
      )
    }
    workedDates.add(day.date)
  }

  const dates = [...workedDates].sort()
  const clientDays = dates.length
  // An empty week is never a warning — 'warn' means the cap is fully USED and the
  // next worked day would breach. cap 0 + zero work → ok; cap 0 + any work → reject.
  const status: DayCapStatus =
    clientDays === 0
      ? 'ok'
      : clientDays > cap
        ? 'reject'
        : clientDays === cap
          ? 'warn'
          : 'ok'

  return {
    status,
    clientDays,
    workedDates: dates,
    weekStart: weekStart ?? '',
    cap,
  }
}
