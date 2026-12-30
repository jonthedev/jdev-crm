/**
 * Hours server functions. Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import { getEngagement, listEngagements } from '../db/queries/engagements.ts'
import { getClient } from '../db/queries/clients.ts'
import { checkDayCap, prospectiveWeek } from '../domain/day-cap.ts'
import type { DayWork } from '../domain/day-cap.ts'
import {
  HoursOutsideTermError,
  assertHoursWithinTerm,
} from '../domain/hours.ts'

import {
  hoursEntryCreateSchema,
  hoursListSchema,
  idOnlyDeleteSchema,
  passInput,
} from './schemas.ts'
import { AppError, toResult } from './errors.ts'
import {
  createHoursEntry,
  deleteHoursEntry,
  listHours,
} from '../db/queries/hours.ts'

export const listHoursFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const query = hoursListSchema.parse(data)
      return listHours(query.engagementId, {
        year: query.year,
        month: query.month,
      })
    }),
  )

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
      // reject refuses; warn lands in the created row's `warnings`.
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
      const warnings =
        cap.status === 'warn'
          ? [
              `day cap reached: ${cap.clientDays} client-days in the week of ${cap.weekStart} equals the cap (${cap.cap}) — the next worked day would breach`,
            ]
          : []
      return {
        ...(await createHoursEntry({
          engagementId: input.engagementId,
          date: input.date,
          hours: input.hours,
          kind: input.kind,
          note: input.note ?? null,
        })),
        warnings,
      }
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
