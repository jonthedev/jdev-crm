/**
 * Cost server functions. Contract: docs/server-functions.md.
 */

import { createServerFn } from '@tanstack/react-start'

import {
  costCreateSchema,
  costUpdateSchema,
  clientIdQuerySchema,
  idSchema,
  passInput,
} from './schemas.ts'
import { toResult } from './errors.ts'
import {
  createCost,
  deleteCost,
  listCosts,
  listUnbilledReimbursableCosts,
  updateCost,
} from '../db/queries/costs.ts'

export const listCostsFn = createServerFn({ method: 'GET' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { clientId } = clientIdQuerySchema.parse(data)
      return listCosts(clientId)
    }),
  )

export const listUnbilledReimbursableCostsFn = createServerFn({
  method: 'GET',
})
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return listUnbilledReimbursableCosts(id)
    }),
  )

export const createCostFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const input = costCreateSchema.parse(data)
      return createCost({
        date: input.date,
        description: input.description,
        category: input.category,
        amountExVat: input.amountExVat,
        vat: input.vat,
        reverseCharge: input.reverseCharge,
        clientId: input.clientId ?? null,
        reimbursable: input.reimbursable,
        receiptRef: input.receiptRef ?? null,
      })
    }),
  )

export const updateCostFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id, ...input } = costUpdateSchema.parse(data)
      return updateCost(id, {
        ...input,
        clientId:
          input.clientId === undefined ? undefined : (input.clientId ?? null),
        receiptRef:
          input.receiptRef === undefined
            ? undefined
            : (input.receiptRef ?? null),
      })
    }),
  )

export const deleteCostFn = createServerFn({ method: 'POST' })
  .validator(passInput)
  .handler(({ data }) =>
    toResult(async () => {
      const { id } = idSchema.parse(data)
      return deleteCost(id)
    }),
  )
