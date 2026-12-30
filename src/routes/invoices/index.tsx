import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import type { z } from 'zod'

import { listClientsFn } from '../../functions/clients.ts'
import { listEngagementsFn } from '../../functions/engagements.ts'
import {
  createInvoiceDraftFn,
  listInvoicesFn,
} from '../../functions/invoices.ts'
import type { invoiceDraftCreateSchema } from '../../functions/schemas.ts'

type DraftInput = z.infer<typeof invoiceDraftCreateSchema>

type EngagementRow = Extract<
  Awaited<ReturnType<typeof listEngagementsFn>>,
  { ok: true }
>['data'][number]

type ClientRow = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export const Route = createFileRoute('/invoices/')({
  component: InvoicesIndexPage,
})

function monthLabel(period: string): string {
  const year = period.slice(0, 4)
  const month = Number(period.slice(5, 7))
  return `${MONTH_NAMES[month - 1]} ${year}`
}

function InvoicesIndexPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const now = new Date()
  const [form, setForm] = useState({
    clientId: null as number | null,
    engagementId: null as number | null,
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1),
  })

  const invoicesQuery = useQuery({
    queryKey: ['invoices'],
    queryFn: () => listInvoicesFn({ data: {} }),
  })
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })
  const engagementsQuery = useQuery({
    queryKey: ['engagements', form.clientId],
    queryFn: () => listEngagementsFn({ data: { id: form.clientId ?? 0 } }),
    enabled: form.clientId !== null,
  })

  const createMutation = useMutation({
    mutationFn: (input: DraftInput) => createInvoiceDraftFn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      navigate({
        to: '/invoices/$id',
        params: { id: String(result.data.id) },
      })
    },
  })

  const clients: ClientRow[] =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []
  const engagements: EngagementRow[] =
    engagementsQuery.data && engagementsQuery.data.ok
      ? engagementsQuery.data.data
      : []

  const createError =
    createMutation.data && !createMutation.data.ok
      ? createMutation.data.error
      : null
  const issues = new Map(
    (createError?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (form.clientId === null || form.engagementId === null) {
      return
    }
    createMutation.mutate({
      clientId: form.clientId,
      engagementId: form.engagementId,
      year: Number(form.year),
      month: Number(form.month),
    })
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">Invoices</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Calculated here, delivered via Wise (ADR-019) — the draft tells you
        exactly what to enter.
      </p>

      {invoicesQuery.isLoading ? (
        <p className="mt-4">Loading…</p>
      ) : invoicesQuery.data && !invoicesQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {invoicesQuery.data.error.message}
        </p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left text-sm">
          <caption className="sr-only">Invoices</caption>
          <thead>
            <tr className="border-b border-neutral-300">
              <th scope="col" className="py-2 pr-4">
                Number
              </th>
              <th scope="col" className="py-2 pr-4">
                Client
              </th>
              <th scope="col" className="py-2 pr-4">
                Period
              </th>
              <th scope="col" className="py-2 pr-4">
                Status
              </th>
              <th scope="col" className="py-2 pr-4">
                Total
              </th>
              <th scope="col" className="py-2" />
            </tr>
          </thead>
          <tbody>
            {(invoicesQuery.data?.data ?? []).map((invoice) => (
              <tr key={invoice.id} className="border-b border-neutral-200">
                <td className="py-2 pr-4">{invoice.invoiceNumber ?? '—'}</td>
                <td className="py-2 pr-4">{invoice.clientName}</td>
                <td className="py-2 pr-4">
                  {monthLabel(invoice.billingPeriod)}
                </td>
                <td className="py-2 pr-4">{invoice.status}</td>
                <td className="py-2 pr-4">
                  {invoice.currency} {invoice.total ?? '—'}
                </td>
                <td className="py-2 text-right">
                  <Link
                    to="/invoices/$id"
                    params={{ id: String(invoice.id) }}
                    className="rounded border border-neutral-400 px-2 py-1 hover:bg-neutral-100"
                  >
                    View
                    <span className="sr-only">
                      {' '}
                      invoice {invoice.invoiceNumber ?? `draft #${invoice.id}`}
                    </span>
                  </Link>
                </td>
              </tr>
            ))}
            {(invoicesQuery.data?.data ?? []).length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-neutral-500">
                  No invoices yet — assemble the first draft below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {clientsQuery.data && clientsQuery.data.ok && (
        <section className="mt-10 border-t border-neutral-200 pt-6">
          <h2 className="text-lg font-semibold">New invoice draft</h2>
          <p className="mt-1 text-sm text-neutral-500">
            The server assembles lines, BTW and totals from the books — create
            it at month-end, after the hours are in.
          </p>
          {createError !== null && createError.code !== 'validation' && (
            <p className="mt-2 text-sm text-red-700" role="alert">
              {createError.message}
            </p>
          )}
          {clients.length === 0 ? (
            <p className="mt-4 text-neutral-500">
              No clients yet —{' '}
              <Link to="/clients" className="text-blue-700 underline">
                add a client
              </Link>{' '}
              first.
            </p>
          ) : (
            <form
              className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
              onSubmit={submit}
            >
              <div>
                <label
                  htmlFor="invoice-client"
                  className="block text-sm font-medium"
                >
                  Client
                </label>
                <select
                  id="invoice-client"
                  required
                  value={form.clientId === null ? '' : String(form.clientId)}
                  onChange={(event) => {
                    const nextId = Number.parseInt(event.target.value, 10)
                    setForm((current) => ({
                      ...current,
                      clientId: Number.isInteger(nextId) ? nextId : null,
                      engagementId: null,
                    }))
                  }}
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                >
                  <option value="" disabled>
                    Select a client…
                  </option>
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
                  htmlFor="invoice-engagement"
                  className="block text-sm font-medium"
                >
                  Engagement
                </label>
                <select
                  id="invoice-engagement"
                  required
                  value={
                    form.engagementId === null ? '' : String(form.engagementId)
                  }
                  onChange={(event) => {
                    const nextId = Number.parseInt(event.target.value, 10)
                    setForm((current) => ({
                      ...current,
                      engagementId: Number.isInteger(nextId) ? nextId : null,
                    }))
                  }}
                  disabled={form.clientId === null}
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1 disabled:bg-neutral-100"
                >
                  <option value="" disabled>
                    {form.clientId === null
                      ? 'Pick a client first…'
                      : 'Select an engagement…'}
                  </option>
                  {engagements.map((engagement) => (
                    <option key={engagement.id} value={String(engagement.id)}>
                      #{engagement.id} · started {engagement.startedAt} ·{' '}
                      {engagement.active ? 'active' : 'closed'}
                    </option>
                  ))}
                </select>
                <FieldError field="engagementId" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="invoice-year"
                  className="block text-sm font-medium"
                >
                  Year
                </label>
                <input
                  id="invoice-year"
                  type="number"
                  step="1"
                  min="2000"
                  max="2100"
                  required
                  value={form.year}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      year: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                />
                <FieldError field="year" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="invoice-month"
                  className="block text-sm font-medium"
                >
                  Month{' '}
                  <span className="font-normal text-neutral-500">
                    (the month the work was done)
                  </span>
                </label>
                <select
                  id="invoice-month"
                  required
                  value={form.month}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      month: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                >
                  {MONTH_NAMES.map((name, index) => (
                    <option key={name} value={String(index + 1)}>
                      {name}
                    </option>
                  ))}
                </select>
                <FieldError field="month" issues={issues} />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
                >
                  {createMutation.isPending ? 'Assembling…' : 'Assemble draft'}
                </button>
              </div>
            </form>
          )}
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
