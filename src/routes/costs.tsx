import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { z } from 'zod'

import { listClientsFn } from '../functions/clients.ts'
import { createCostFn, listCostsFn } from '../functions/costs.ts'
import type { costCreateSchema } from '../functions/schemas.ts'

type CostCreateInput = z.infer<typeof costCreateSchema>

type CostRow = Extract<
  Awaited<ReturnType<typeof listCostsFn>>,
  { ok: true }
>['data'][number]

type ClientRow = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

interface CostForm {
  date: string
  description: string
  category: CostCreateInput['category']
  amountExVat: string
  vat: string
  clientId: number | null
  reimbursable: boolean
  receiptRef: string
}

const EMPTY_FORM: CostForm = {
  date: '',
  description: '',
  category: 'tooling',
  amountExVat: '',
  vat: '',
  clientId: null,
  reimbursable: false,
  receiptRef: '',
}

const CATEGORIES: CostCreateInput['category'][] = [
  'tooling',
  'hosting',
  'hardware/homelab',
  'education',
  'other',
]

export const Route = createFileRoute('/costs')({
  component: CostsPage,
})

function CostsPage() {
  const queryClient = useQueryClient()

  const costsQuery = useQuery({
    queryKey: ['costs'],
    queryFn: () => listCostsFn({ data: {} }),
  })
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })

  const [form, setForm] = useState<CostForm>({ ...EMPTY_FORM })

  const createMutation = useMutation({
    mutationFn: (input: CostCreateInput) => createCostFn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['costs'] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      setForm({ ...EMPTY_FORM })
    },
  })

  const costs: CostRow[] =
    costsQuery.data && costsQuery.data.ok ? costsQuery.data.data : []
  const clients: ClientRow[] =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []

  function clientName(clientId: number | null): string {
    if (clientId === null) {
      return '—'
    }
    const client = clients.find((row) => row.id === clientId)
    return client === undefined ? `Client #${clientId}` : client.name
  }

  const createError =
    createMutation.data && !createMutation.data.ok
      ? createMutation.data.error
      : null
  const issues = new Map(
    (createError?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    createMutation.mutate({
      date: form.date,
      description: form.description,
      category: form.category,
      amountExVat: form.amountExVat,
      vat: form.vat,
      clientId: form.clientId,
      reimbursable: form.clientId !== null && form.reimbursable,
      receiptRef: form.receiptRef === '' ? null : form.receiptRef,
    })
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">Costs</h1>
      <p className="mt-2 text-sm text-neutral-600">
        The expense ledger — feeds the quarterly BTW filing; reimbursable costs
        surface on the client's next invoice (ADR-007).
      </p>

      {costsQuery.isLoading ? (
        <p className="mt-4">Loading…</p>
      ) : costsQuery.data && !costsQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {costsQuery.data.error.message}
        </p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left text-sm">
          <caption className="sr-only">Costs</caption>
          <thead>
            <tr className="border-b border-neutral-300">
              <th scope="col" className="py-2 pr-4">
                Date
              </th>
              <th scope="col" className="py-2 pr-4">
                Description
              </th>
              <th scope="col" className="py-2 pr-4">
                Category
              </th>
              <th scope="col" className="py-2 pr-4">
                Ex VAT
              </th>
              <th scope="col" className="py-2 pr-4">
                BTW
              </th>
              <th scope="col" className="py-2 pr-4">
                Client
              </th>
              <th scope="col" className="py-2">
                Reimb.
              </th>
            </tr>
          </thead>
          <tbody>
            {costs.map((cost) => (
              <tr key={cost.id} className="border-b border-neutral-200">
                <td className="py-2 pr-4">{cost.date}</td>
                <td className="py-2 pr-4">{cost.description}</td>
                <td className="py-2 pr-4">{cost.category}</td>
                <td className="py-2 pr-4">{cost.amountExVat}</td>
                <td className="py-2 pr-4">{cost.vat}</td>
                <td className="py-2 pr-4">{clientName(cost.clientId)}</td>
                <td className="py-2">
                  {cost.reimbursable ? 'reimbursable' : '—'}
                </td>
              </tr>
            ))}
            {costs.length === 0 && (
              <tr>
                <td colSpan={7} className="py-4 text-neutral-500">
                  No costs recorded yet — add the first one below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {clientsQuery.data && clientsQuery.data.ok && (
        <section className="mt-10 border-t border-neutral-200 pt-6">
          <h2 className="text-lg font-semibold">Add a cost</h2>
          <p className="mt-1 text-sm text-neutral-500">
            Record what the receipt says — cost BTW is incurred, recorded as-is.
          </p>
          {createError !== null && createError.code !== 'validation' && (
            <p className="mt-2 text-sm text-red-700" role="alert">
              {createError.message}
            </p>
          )}
          <form
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
            onSubmit={submit}
          >
            <div>
              <label htmlFor="cost-date" className="block text-sm font-medium">
                Date
              </label>
              <input
                id="cost-date"
                type="date"
                required
                value={form.date}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    date: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              />
              <FieldError field="date" issues={issues} />
            </div>
            <div>
              <label
                htmlFor="cost-description"
                className="block text-sm font-medium"
              >
                Description
              </label>
              <input
                id="cost-description"
                required
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              />
              <FieldError field="description" issues={issues} />
            </div>
            <div>
              <label
                htmlFor="cost-category"
                className="block text-sm font-medium"
              >
                Category
              </label>
              <select
                id="cost-category"
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    category: event.target.value as CostForm['category'],
                  }))
                }
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              <FieldError field="category" issues={issues} />
            </div>
            <div>
              <label
                htmlFor="cost-receiptRef"
                className="block text-sm font-medium"
              >
                Receipt reference{' '}
                <span className="font-normal text-neutral-500">(optional)</span>
              </label>
              <input
                id="cost-receiptRef"
                value={form.receiptRef}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    receiptRef: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              />
              <FieldError field="receiptRef" issues={issues} />
            </div>
            <div>
              <label
                htmlFor="cost-amountExVat"
                className="block text-sm font-medium"
              >
                Amount ex VAT
              </label>
              <input
                id="cost-amountExVat"
                type="number"
                step="any"
                min="0.01"
                required
                value={form.amountExVat}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    amountExVat: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              />
              <FieldError field="amountExVat" issues={issues} />
            </div>
            <div>
              <label htmlFor="cost-vat" className="block text-sm font-medium">
                BTW paid{' '}
                <span className="font-normal text-neutral-500">
                  (0 for reverse-charge)
                </span>
              </label>
              <input
                id="cost-vat"
                type="number"
                step="any"
                min="0"
                required
                value={form.vat}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    vat: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              />
              <FieldError field="vat" issues={issues} />
            </div>
            <div>
              <label
                htmlFor="cost-client"
                className="block text-sm font-medium"
              >
                Client link{' '}
                <span className="font-normal text-neutral-500">
                  (none = business expense)
                </span>
              </label>
              <select
                id="cost-client"
                value={form.clientId === null ? '' : String(form.clientId)}
                onChange={(event) => {
                  const nextId = Number.parseInt(event.target.value, 10)
                  const linked = Number.isInteger(nextId) && nextId > 0
                  setForm((current) => ({
                    ...current,
                    clientId: linked ? nextId : null,
                    reimbursable: linked ? current.reimbursable : false,
                  }))
                }}
                className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
              >
                <option value="">— none (business expense) —</option>
                {clients.map((client) => (
                  <option key={client.id} value={String(client.id)}>
                    {client.name}
                  </option>
                ))}
              </select>
              <FieldError field="clientId" issues={issues} />
            </div>
            <div>
              <label
                htmlFor="cost-reimbursable"
                className="block text-sm font-medium"
              >
                Reimbursable to the client{' '}
                <span className="font-normal text-neutral-500">
                  (needs a client link)
                </span>
              </label>
              <input
                id="cost-reimbursable"
                type="checkbox"
                checked={form.clientId !== null && form.reimbursable}
                disabled={form.clientId === null}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    reimbursable: event.target.checked,
                  }))
                }
                className="mt-2 block h-4 w-4"
              />
              <FieldError field="reimbursable" issues={issues} />
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
              >
                {createMutation.isPending ? 'Adding…' : 'Add cost'}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  )
}

function FieldError({
  field,
  issues,
}: {
  field: string
  issues: Map<string, string>
}) {
  const message = issues.get(field)
  if (message === undefined) {
    return null
  }
  return (
    <p className="mt-1 text-sm text-red-700" role="alert">
      {message}
    </p>
  )
}
