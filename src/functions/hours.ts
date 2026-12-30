/**
 * Hours server functions. Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import { getEngagement } from '../db/queries/engagements.ts'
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
      return createHoursEntry({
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
