/**
 * Engagement server functions. Terms are immutable (ADR-017): create +
 * close (ended_at/active) + delete only. Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import {
  engagementCreateSchema,
  engagementUpdateSchema,
  idSchema,
  passInput,
} from './schemas.ts'
import { toResult } from './errors.ts'
import {
  createEngagement,
  deleteEngagement,
  getEngagement,
  listAllEngagements,
  listEngagements,
  closeEngagement,
} from '../db/queries/engagements.ts'

export const listEngagementsFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return listEngagements(id)
    }),
  )

export const listAllEngagementsFn = createServerFn({ method: 'GET' }).handler(
  () => toResult(listAllEngagements),
)

export const getEngagementFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return getEngagement(id)
    }),
  )

export const createEngagementFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = engagementCreateSchema.parse(data)
      return createEngagement({
        clientId: input.clientId,
        retainerAmount: input.retainerAmount ?? null,
        coveredHoursMo: input.coveredHoursMo ?? null,
        overflowRate: input.overflowRate,
        currency: input.currency,
        startedAt: input.startedAt,
        endedAt: input.endedAt ?? null,
      })
    }),
  )

export const closeEngagementFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id, ...patch } = engagementUpdateSchema.parse(data)
      return closeEngagement(id, {
        endedAt:
          patch.endedAt === undefined ? undefined : (patch.endedAt ?? null),
        active: patch.active,
      })
    }),
  )

export const deleteEngagementFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return deleteEngagement(id)
    }),
  )
