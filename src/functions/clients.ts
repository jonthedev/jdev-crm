/**
 * Client server functions — the ONLY way UI code touches client data
 * (AGENTS.md architecture: the UI never imports src/db).
 * Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import {
  clientCreateSchema,
  clientUpdateSchema,
  idSchema,
  passInput,
} from './schemas.ts'
import { toResult } from './errors.ts'
import {
  createClient,
  deleteClient,
  getClient,
  listClients,
  updateClient,
} from '../db/queries/clients.ts'

export const listClientsFn = createServerFn({ method: 'GET' }).handler(() =>
  toResult(listClients),
)

export const getClientFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return getClient(id)
    }),
  )

export const createClientFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = clientCreateSchema.parse(data)
      return createClient({
        ...input,
        country: input.country.toUpperCase(),
        vatId: input.vatId ?? null,
        notes: input.notes ?? null,
      })
    }),
  )

export const updateClientFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id, ...input } = clientUpdateSchema.parse(data)
      return updateClient(id, {
        ...input,
        ...(input.country === undefined
          ? {}
          : { country: input.country.toUpperCase() }),
        vatId: input.vatId === undefined ? undefined : (input.vatId ?? null),
        notes: input.notes === undefined ? undefined : (input.notes ?? null),
      })
    }),
  )

export const deleteClientFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return deleteClient(id)
    }),
  )
