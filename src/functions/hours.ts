/**
 * Hours server functions. Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import { getEngagement, listEngagements } from '../db/queries/engagements.ts'
import { getClient } from '../db/queries/clients.ts'
import { checkDayCap, prospectiveWeek, weekBounds } from '../domain/day-cap.ts'
import type { DayWork } from '../domain/day-cap.ts'
import {
  HoursOutsideTermError,
  assertHoursWithinTerm,
  billingPeriodEnd,
  classifyHours,
} from '../domain/hours.ts'
import { parseMoney } from '../domain/money.ts'

import {
  hoursEntryCreateSchema,
  hoursListSchema,
  idOnlyDeleteSchema,
  passInput,
} from './schemas.ts'
import { AppError, toResult } from './errors.ts'
import {
  coveringInvoice,
  createHoursEntry,
  deleteHoursEntry,
  frozenMessage,
  listHours,
} from '../db/queries/hours.ts'

export const listHoursFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(async ({ data }) =>
    toResult(async () => {
      const query = hoursListSchema.parse(data)
      const engagement = await getEngagement(query.engagementId)
      const client = await getClient(engagement.clientId)
      const rows = await listHours(query.engagementId, {
        year: query.year,
        month: query.month,
      })
      const entries = rows.map((entry) => ({
        date: entry.date,
        hours: entry.hours,
        kind: entry.kind,
      }))
      const warnings: string[] = []

      // Covered pool (retainer engagements): overflow hours surface at read —
      // computed by the tested classifyHours, never in the UI.
      if (engagement.coveredHoursMo !== null) {
        const classification = classifyHours(
          entries,
          { coveredHoursMo: engagement.coveredHoursMo },
          { year: query.year, month: query.month },
        )
        if (parseMoney(classification.overflowHours) > 0) {
          warnings.push(
            `covered pool exceeded: ${classification.overflowHours} h this month bills as overflow at ${engagement.overflowRate}/h`,
          )
        }
      }

      // Day-cap weeks overlapping the month — adjacent months fetched so
      // Mon–Sun weeks straddling the month edge evaluate complete.
      const prevPeriod =
        query.month === 1
          ? { year: query.year - 1, month: 12 }
          : { year: query.year, month: query.month - 1 }
      const nextPeriod =
        query.month === 12
          ? { year: query.year + 1, month: 1 }
          : { year: query.year, month: query.month + 1 }
      const [prevRows, nextRows] = await Promise.all([
        listHours(query.engagementId, prevPeriod),
        listHours(query.engagementId, nextPeriod),
      ])
      const weekBuckets = new Map<string, DayWork[]>()
      for (const entry of [...entries, ...prevRows, ...nextRows]) {
        const { start } = weekBounds(entry.date)
        const bucket = weekBuckets.get(start) ?? []
        bucket.push({ date: entry.date, hours: entry.hours })
        weekBuckets.set(start, bucket)
      }
      const monthStart = `${query.year}-${String(query.month).padStart(2, '0')}-01`
      const monthEnd = billingPeriodEnd({
        year: query.year,
        month: query.month,
      })
      for (const [weekStart, weekEntries] of [...weekBuckets.entries()].sort(
        ([a], [b]) => (a < b ? -1 : 1),
      )) {
        const bounds = weekBounds(weekStart)
        if (bounds.end < monthStart || bounds.start > monthEnd) {
          continue // weeks outside the viewed month don't belong on this page
        }
        const result = checkDayCap(weekEntries, client.maxDaysPerWeek)
        if (result.status === 'warn') {
          warnings.push(
            `week of ${weekStart}: ${result.clientDays} client-days equals the cap (${client.maxDaysPerWeek}) — the next worked day would breach`,
          )
        } else if (result.status === 'reject') {
          warnings.push(
            `week of ${weekStart}: ${result.clientDays} client-days exceed the cap (${client.maxDaysPerWeek})`,
          )
        }
      }

      // An invoiced (sent/paid) period: hours recorded here appear on no
      // invoice — visible, corrections are credit invoices (ADR-009).
      const covering = await coveringInvoice(
        engagement.clientId,
        monthOf(query),
      )
      if (covering !== undefined && covering.status !== 'draft') {
        const reference = covering.invoiceNumber ?? 'a draft'
        warnings.push(
          `${monthOf(query)} is invoiced (${reference}, ${covering.status}) — hours recorded here appear on no invoice; corrections are credit invoices (ADR-009)`,
        )
      }

      return { entries: rows, warnings }
    }),
  )

function monthOf(query: { year: number; month: number }): string {
  return `${query.year}-${String(query.month).padStart(2, '0')}`
}

export const createHoursEntryFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = hoursEntryCreateSchema.parse(data)
      // Term guard (ADR-017): hours belong inside the engagement's term —
      // before start / after end is a bookkeeping error, refused as `domain`.
      const engagement = await getEngagement(input.engagementId)
      try {
        assertHoursWithinTerm(input.date, {
          startedAt: engagement.startedAt,
          endedAt: engagement.endedAt,
        })
      } catch (error) {
        if (error instanceof HoursOutsideTermError) {
          throw new AppError('domain', error.message)
        }
        throw error
      }
      // Day cap (ADR-014), wired at entry: the CLIENT's worked days in the
      // entry's Mon–Sun week — across all their engagements, gifts included.
      // reject refuses; warn-level weeks surface via listHoursFn warnings.
      const client = await getClient(engagement.clientId)
      const existing: DayWork[] = []
      for (const clientEngagement of await listEngagements(client.id)) {
        for (const entry of await listHours(clientEngagement.id)) {
          existing.push({ date: entry.date, hours: entry.hours })
        }
      }
      const cap = checkDayCap(
        prospectiveWeek(existing, { date: input.date, hours: input.hours }),
        client.maxDaysPerWeek,
      )
      if (cap.status === 'reject') {
        throw new AppError(
          'domain',
          `day cap exceeded: ${cap.clientDays} client-days in the week of ${cap.weekStart} — the cap is ${cap.cap}`,
        )
      }
      // Period freeze (ADR-019 lane): a DRAFT covering this client + month
      // freezes it — the escape is deleting the draft. Sent/paid periods stay
      // frozen for deletes; additions surface the invoiced notice via
      // listHoursFn warnings.
      const covering = await coveringInvoice(
        engagement.clientId,
        input.date.slice(0, 7),
      )
      if (covering !== undefined && covering.status === 'draft') {
        throw new AppError(
          'domain',
          frozenMessage(input.date.slice(0, 7), covering),
        )
      }
      return await createHoursEntry({
        engagementId: input.engagementId,
        date: input.date,
        hours: input.hours,
        kind: input.kind,
        note: input.note ?? null,
      })
    }),
  )

export const deleteHoursEntryFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idOnlyDeleteSchema.parse(data)
      return deleteHoursEntry(id)
    }),
  )
