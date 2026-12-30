import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import type { z } from 'zod'

import {
  createInvoiceDraftFn,
  listDraftablePeriodsFn,
  listInvoicesFn,
} from '../../functions/invoices.ts'
import type { invoiceDraftCreateSchema } from '../../functions/schemas.ts'

type DraftInput = z.infer<typeof invoiceDraftCreateSchema>

type DraftablePeriodRow = Extract<
  Awaited<ReturnType<typeof listDraftablePeriodsFn>>,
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

function monthLabelOf(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`
}

/** `2027-01-04` → `04 JAN 2027` — months as text, no locale tricks. */
function formatDate(date: string): string {
  const day = date.slice(8, 10)
  const month = Number(date.slice(5, 7))
  return `${day} ${MONTH_NAMES[month - 1]} ${date.slice(0, 4)}`
}

function InvoicesIndexPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const invoicesQuery = useQuery({
    queryKey: ['invoices'],
    queryFn: () => listInvoicesFn({ data: {} }),
  })
  const draftableQuery = useQuery({
    queryKey: ['invoices', 'draftable'],
    queryFn: listDraftablePeriodsFn,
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

  const createError =
    createMutation.data && !createMutation.data.ok
      ? createMutation.data.error
      : null

  const draftable: DraftablePeriodRow[] =
    draftableQuery.data && draftableQuery.data.ok
      ? draftableQuery.data.data
      : []

  function trackerMonth(period: DraftablePeriodRow): string {
    const latest = period.months.at(-1)
    if (latest !== undefined) {
      return `${latest.year}-${String(latest.month).padStart(2, '0')}`
    }
    return period.startedAt.slice(0, 7)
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
                  No invoices yet — draft the first one below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      <section className="mt-10 border-t border-neutral-200 pt-6">
        <h2 className="text-lg font-semibold">Ready to invoice</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Months holding billable hours, per engagement — the server assembles
          lines, BTW and totals; you cannot pick an empty period.
        </p>
        {createError !== null && (
          <p className="mt-2 text-sm text-red-700" role="alert">
            {createError.message}
          </p>
        )}

        {draftableQuery.isLoading ? (
          <p className="mt-4">Loading…</p>
        ) : draftableQuery.data && !draftableQuery.data.ok ? (
          <p className="mt-4 text-red-700" role="alert">
            {draftableQuery.data.error.message}
          </p>
        ) : draftable.length === 0 ? (
          <p className="mt-4 text-neutral-500">
            No engagements yet —{' '}
            <Link to="/engagements" className="text-blue-700 underline">
              add one
            </Link>{' '}
            first.
          </p>
        ) : (
          draftable.map((period) => (
            <section key={period.engagementId} className="mt-6 first:mt-4">
              <h3 className="font-semibold">
                {period.clientName} — #{period.engagementId}
                <span className="ml-2 font-normal text-sm text-neutral-500">
                  {period.active ? 'active' : 'closed'} · term{' '}
                  {formatDate(period.startedAt)}
                  {period.endedAt === null
                    ? ' → open'
                    : ` → ${formatDate(period.endedAt)}`}
                </span>
              </h3>
              {period.months.length === 0 ? (
                <p className="mt-1 text-sm text-neutral-500">
                  No billable hours yet —{' '}
                  <Link
                    to="/engagements/$id"
                    params={{ id: String(period.engagementId) }}
                    search={{ month: trackerMonth(period) }}
                    className="text-blue-700 underline"
                  >
                    log them on the tracker
                  </Link>
                  .
                </p>
              ) : (
                <ul className="mt-2">
                  {period.months.map((month) => (
                    <li
                      key={`${month.year}-${month.month}`}
                      className="flex items-center justify-between border-b border-neutral-200 py-2 text-sm"
                    >
                      <span>
                        {monthLabelOf(month.year, month.month)} ·{' '}
                        <strong>{month.hours}</strong> h billable
                      </span>
                      {month.drafted ? (
                        <span className="text-neutral-500">invoiced ✓</span>
                      ) : (
                        <button
                          type="button"
                          disabled={createMutation.isPending}
                          onClick={() =>
                            createMutation.mutate({
                              clientId: period.clientId,
                              engagementId: period.engagementId,
                              year: month.year,
                              month: month.month,
                            })
                          }
                          className="rounded bg-neutral-900 px-3 py-1 font-medium text-white disabled:opacity-50"
                        >
                          {createMutation.isPending
                            ? 'Assembling…'
                            : 'Draft it'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))
        )}
      </section>
    </main>
  )
}
