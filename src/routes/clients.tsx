import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { z } from 'zod'

import {
  createClientFn,
  listClientsFn,
  updateClientFn,
} from '../functions/clients.ts'
import type { clientCreateSchema } from '../functions/schemas.ts'

type ClientCreateInput = z.infer<typeof clientCreateSchema>

type ClientRowFromApi = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

export const Route = createFileRoute('/clients')({
  component: ClientsPage,
})

const EMPTY_FORM: ClientCreateInput = {
  name: '',
  status: 'prospect',
  rateTier: 'relationship',
  maxDaysPerWeek: 2,
  vatId: '',
  country: 'NL',
  address: '',
  currency: 'EUR',
  notes: '',
}

function ClientsPage() {
  const queryClient = useQueryClient()
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })

  const [form, setForm] = useState<ClientCreateInput>({ ...EMPTY_FORM })
  const [editingId, setEditingId] = useState<number | null>(null)

  const saveMutation = useMutation({
    mutationFn: async (input: ClientCreateInput) => {
      if (editingId === null) {
        return createClientFn({ data: input })
      }
      return updateClientFn({ data: { id: editingId, ...input } })
    },
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['clients'] })
      if (editingId !== null) {
        queryClient.invalidateQueries({ queryKey: ['client', editingId] })
      }
      resetForm()
    },
  })

  function resetForm(): void {
    setForm({ ...EMPTY_FORM })
    setEditingId(null)
  }

  function startEdit(client: ClientRowFromApi): void {
    setEditingId(client.id)
    setForm({
      name: client.name,
      status: client.status,
      rateTier: client.rateTier,
      maxDaysPerWeek: client.maxDaysPerWeek,
      vatId: client.vatId ?? '',
      country: client.country,
      address: client.address,
      currency: client.currency,
      notes: client.notes ?? '',
    })
  }

  function setField(field: keyof ClientCreateInput, value: string): void {
    setForm((current) => ({
      ...current,
      [field]: field === 'maxDaysPerWeek' ? Number(value) || 1 : value,
    }))
  }

  function fieldProps(field: keyof ClientCreateInput) {
    return {
      id: `client-${field}`,
      value: String(form[field]),
      onChange: (
        event: React.ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => setField(field, event.target.value),
    }
  }

  const error =
    saveMutation.data && !saveMutation.data.ok ? saveMutation.data.error : null
  const issues = new Map(
    (error?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )

  const rows: ClientRowFromApi[] =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">Clients</h1>

      {clientsQuery.isLoading ? (
        <p className="mt-4">Loading…</p>
      ) : clientsQuery.data && !clientsQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {clientsQuery.data.error.message}
        </p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left text-sm">
          <caption className="sr-only">Clients</caption>
          <thead>
            <tr className="border-b border-neutral-300">
              <th scope="col" className="py-2 pr-4">
                Name
              </th>
              <th scope="col" className="py-2 pr-4">
                Status
              </th>
              <th scope="col" className="py-2 pr-4">
                Rate tier
              </th>
              <th scope="col" className="py-2 pr-4">
                Days/week
              </th>
              <th scope="col" className="py-2 pr-4">
                Country
              </th>
              <th scope="col" className="py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((client) => (
              <tr key={client.id} className="border-b border-neutral-200">
                <td className="py-2 pr-4">{client.name}</td>
                <td className="py-2 pr-4">{client.status}</td>
                <td className="py-2 pr-4">{client.rateTier}</td>
                <td className="py-2 pr-4">{client.maxDaysPerWeek}</td>
                <td className="py-2 pr-4">{client.country}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => startEdit(client)}
                    className="rounded border border-neutral-400 px-2 py-1 hover:bg-neutral-100"
                  >
                    Edit<span className="sr-only"> {client.name}</span>
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-neutral-500">
                  No clients yet — add the first one below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      <section className="mt-10 border-t border-neutral-200 pt-6">
        <h2 className="text-lg font-semibold">
          {editingId === null ? 'Add a client' : `Editing client #${editingId}`}
        </h2>
        {error !== null && error.code !== 'validation' && (
          <p className="mt-2 text-sm text-red-700" role="alert">
            {error.message}
          </p>
        )}
        <form
          className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            saveMutation.mutate(form)
          }}
        >
          <div>
            <label htmlFor="client-name" className="block text-sm font-medium">
              Name
            </label>
            <input
              {...fieldProps('name')}
              required
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="name" issues={issues} />
          </div>
          <div>
            <label
              htmlFor="client-status"
              className="block text-sm font-medium"
            >
              Status
            </label>
            <select
              {...fieldProps('status')}
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            >
              <option value="prospect">prospect</option>
              <option value="active">active</option>
              <option value="inactive">inactive</option>
            </select>
            <FieldError field="status" issues={issues} />
          </div>
          <div>
            <label
              htmlFor="client-rateTier"
              className="block text-sm font-medium"
            >
              Rate tier{' '}
              <span className="font-normal text-neutral-500">
                (display only)
              </span>
            </label>
            <select
              {...fieldProps('rateTier')}
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            >
              <option value="relationship">relationship</option>
              <option value="market">market</option>
            </select>
            <FieldError field="rateTier" issues={issues} />
          </div>
          <div>
            <label
              htmlFor="client-maxDaysPerWeek"
              className="block text-sm font-medium"
            >
              Max client-days / week
            </label>
            <input
              {...fieldProps('maxDaysPerWeek')}
              type="number"
              min={1}
              max={7}
              required
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="maxDaysPerWeek" issues={issues} />
          </div>
          <div>
            <label htmlFor="client-vatId" className="block text-sm font-medium">
              VAT ID{' '}
              <span className="font-normal text-neutral-500">
                (EU B2B only)
              </span>
            </label>
            <input
              {...fieldProps('vatId')}
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="vatId" issues={issues} />
          </div>
          <div>
            <label
              htmlFor="client-country"
              className="block text-sm font-medium"
            >
              Country{' '}
              <span className="font-normal text-neutral-500">
                (ISO alpha-2 — drives the VAT regime)
              </span>
            </label>
            <input
              {...fieldProps('country')}
              required
              maxLength={2}
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1 uppercase"
            />
            <FieldError field="country" issues={issues} />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="client-address"
              className="block text-sm font-medium"
            >
              Address{' '}
              <span className="font-normal text-neutral-500">
                (print requirement)
              </span>
            </label>
            <input
              {...fieldProps('address')}
              required
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="address" issues={issues} />
          </div>
          <div>
            <label
              htmlFor="client-currency"
              className="block text-sm font-medium"
            >
              Currency
            </label>
            <input
              {...fieldProps('currency')}
              required
              maxLength={3}
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="currency" issues={issues} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="client-notes" className="block text-sm font-medium">
              Notes
            </label>
            <textarea
              {...fieldProps('notes')}
              rows={2}
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="notes" issues={issues} />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {saveMutation.isPending
                ? 'Saving…'
                : editingId === null
                  ? 'Add client'
                  : 'Save changes'}
            </button>
            {editingId !== null && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded border border-neutral-400 px-4 py-2 hover:bg-neutral-100"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>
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
