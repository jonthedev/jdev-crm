import { useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { z } from 'zod'

import type { listClientsFn } from '../../functions/clients.ts'
import { getClientFn } from '../../functions/clients.ts'
import {
  deleteInvoiceDraftFn,
  getInvoiceFn,
  markInvoicePaidFn,
  recordInvoiceSentFn,
} from '../../functions/invoices.ts'
import type {
  invoiceRecordSentSchema,
  markInvoicePaidSchema,
} from '../../functions/schemas.ts'

type RecordSentInput = z.infer<typeof invoiceRecordSentSchema>
type MarkPaidInput = z.infer<typeof markInvoicePaidSchema>

type InvoiceDetail = Extract<
  Awaited<ReturnType<typeof getInvoiceFn>>,
  { ok: true }
>['data']

type InvoiceLine = InvoiceDetail['lines'][number]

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

export const Route = createFileRoute('/invoices/$id')({
  component: InvoiceDetailPage,
})

function monthLabel(period: string): string {
  const year = period.slice(0, 4)
  const month = Number(period.slice(5, 7))
  return `${MONTH_NAMES[month - 1]} ${year}`
}

/** Wise worksheet text per line — quantity is always 1 × the line amount. */
function worksheetItem(line: InvoiceLine, period: string): string {
  if (line.kind === 'retainer') {
    return `Retainer — ${monthLabel(period)}`
  }
  if (line.kind === 'overflow') {
    return `Overflow — ${line.hours ?? '?'} h × ${line.rate ?? '?'}`
  }
  return `Reimbursable — ${line.costDescription ?? `cost #${line.costId}`}`
}

/** The tax instruction per the snapshotted regime (ADR-016). */
function taxInstruction(regime: string): string {
  if (regime === 'nl_21') {
    return '21%'
  }
  if (regime === 'eu_reverse_charge') {
    return '0% (reverse charge)'
  }
  return '0% (outside EU VAT scope)'
}

function additionalInfo(regime: string, vatId: string | null): string {
  if (regime === 'nl_21') {
    return '— (nothing extra: regular 21% BTW)'
  }
  if (regime === 'eu_reverse_charge') {
    return `BTW verlegd (reverse charge) — client VAT ID: ${vatId ?? 'MISSING — check the client record'}`
  }
  return '— (0%, outside EU VAT scope)'
}

const MONTHS_SHORT = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
]

/** `2027-01-04` → `04 JAN 2027` — months as text, no locale tricks. */
function formatDate(date: string): string {
  const day = date.slice(8, 10)
  const month = Number(date.slice(5, 7))
  return `${day} ${MONTHS_SHORT[month - 1]} ${date.slice(0, 4)}`
}

function InvoiceDetailPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { id } = Route.useParams()
  const invoiceId = Number.parseInt(id, 10)
  const validId = Number.isInteger(invoiceId) && invoiceId > 0

  const invoiceQuery = useQuery({
    queryKey: ['invoice', invoiceId],
    queryFn: () => getInvoiceFn({ data: { invoiceId } }),
    enabled: validId,
  })
  const invoice =
    invoiceQuery.data && invoiceQuery.data.ok ? invoiceQuery.data.data : null

  const clientQuery = useQuery({
    queryKey: ['client', invoice?.clientId],
    queryFn: () => getClientFn({ data: { id: invoice?.clientId ?? 0 } }),
    enabled: invoice !== null,
  })
  const client: ClientRow | null =
    clientQuery.data && clientQuery.data.ok ? clientQuery.data.data : null

  const [sentForm, setSentForm] = useState({ invoiceNumber: '', issuedAt: '' })
  const [paidForm, setPaidForm] = useState({ paidAt: '' })

  const recordSentMutation = useMutation({
    mutationFn: (input: RecordSentInput) =>
      recordInvoiceSentFn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoice', invoiceId] })
    },
  })
  const markPaidMutation = useMutation({
    mutationFn: (input: MarkPaidInput) => markInvoicePaidFn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoice', invoiceId] })
    },
  })

  const sentError =
    recordSentMutation.data && !recordSentMutation.data.ok
      ? recordSentMutation.data.error
      : null
  const sentIssues = new Map(
    (sentError?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )
  const paidError =
    markPaidMutation.data && !markPaidMutation.data.ok
      ? markPaidMutation.data.error
      : null

  const deleteDraftMutation = useMutation({
    mutationFn: () => deleteInvoiceDraftFn({ data: { invoiceId } }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.removeQueries({ queryKey: ['invoice', invoiceId] })
      navigate({ to: '/invoices' })
    },
  })

  if (!validId) {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <h1 className="text-2xl font-bold">Invoice</h1>
        <p className="mt-4 text-red-700" role="alert">
          Invalid invoice id: {id}
        </p>
        <Link
          to="/invoices"
          className="mt-2 inline-block text-blue-700 underline"
        >
          Back to invoices
        </Link>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">
        Invoice{' '}
        {invoice === null
          ? `#${invoiceId}`
          : (invoice.invoiceNumber ?? '— draft')}
      </h1>

      {invoiceQuery.isLoading ? (
        <p className="mt-4">Loading…</p>
      ) : invoiceQuery.data && !invoiceQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {invoiceQuery.data.error.message}
        </p>
      ) : (
        invoice !== null && (
          <>
            <p className="mt-2 text-sm text-neutral-600">
              {client === null ? `Client #${invoice.clientId}` : client.name} ·{' '}
              {monthLabel(invoice.billingPeriod)} · status:{' '}
              <span className="font-semibold">{invoice.status}</span>
              {invoice.issuedAt !== null &&
                ` · issued ${formatDate(invoice.issuedAt)}`}
              {invoice.paidAt !== null &&
                ` · paid ${formatDate(invoice.paidAt)}`}
            </p>

            <table className="mt-6 w-full border-collapse text-left text-sm">
              <caption className="sr-only">Invoice lines</caption>
              <thead>
                <tr className="border-b border-neutral-300">
                  <th scope="col" className="py-2 pr-4">
                    Kind
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Description
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Hours
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Rate
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((line) => (
                  <tr key={line.id} className="border-b border-neutral-200">
                    <td className="py-2 pr-4">{line.kind}</td>
                    <td className="py-2 pr-4">
                      {line.kind === 'reimbursable_cost'
                        ? (line.costDescription ?? `cost #${line.costId}`)
                        : line.kind === 'retainer'
                          ? 'Monthly retainer (flat)'
                          : 'Overflow hours'}
                    </td>
                    <td className="py-2 pr-4">{line.hours ?? '—'}</td>
                    <td className="py-2 pr-4">{line.rate ?? '—'}</td>
                    <td className="py-2 text-right">
                      {invoice.currency} {line.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <section className="mt-6 border-t border-neutral-200 pt-4">
              <h2 className="text-lg font-semibold">Earnings</h2>
              <dl className="mt-2 grid grid-cols-1 gap-x-16 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex justify-between gap-4">
                  <dt>Total ex VAT</dt>
                  <dd>
                    {invoice.currency} {invoice.totalExVat ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>BTW ({invoice.vatRate}%)</dt>
                  <dd>
                    {invoice.currency} {invoice.vat ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-t border-neutral-200 pt-1">
                  <dt className="font-semibold">Total</dt>
                  <dd className="font-semibold">
                    {invoice.currency} {invoice.total ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>
                    Income tax &amp; Zvw buffer ({invoice.setAsidePct}% of ex
                    VAT)
                  </dt>
                  <dd>
                    {invoice.currency} {invoice.setAside}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-t border-neutral-200 pt-1">
                  <dt className="font-semibold">
                    Spendable net (before business costs)
                  </dt>
                  <dd className="font-semibold">
                    {invoice.currency} {invoice.netAfterSetAside}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-xs text-neutral-500">
                Split on payment: reserve the full BTW ({invoice.currency}{' '}
                {invoice.vat}) for the quarterly filing — partially recoverable
                through VAT paid on business costs — plus the income-tax &amp;
                Zvw buffer. The {invoice.setAsidePct}% default errs conservative
                (~20–35% by billing pace); the buffer is an approximation, never
                a tax filing.
              </p>
            </section>

            {invoice.status === 'draft' && (
              <>
                <section className="mt-8 border-t border-neutral-200 pt-4">
                  <h2 className="text-lg font-semibold">
                    Wise entry worksheet
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500">
                    Create the invoice in Wise with exactly these values —
                    quantity is always 1 × the line amount.
                  </p>
                  <table className="mt-3 w-full border-collapse text-left text-sm">
                    <caption className="sr-only">
                      Wise form values for this draft
                    </caption>
                    <thead>
                      <tr className="border-b border-neutral-300">
                        <th scope="col" className="py-2 pr-4">
                          Wise field
                        </th>
                        <th scope="col" className="py-2">
                          Value
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-neutral-200">
                        <td className="py-2 pr-4">Customer</td>
                        <td className="py-2">
                          {client === null
                            ? `Client #${invoice.clientId}`
                            : client.name}
                        </td>
                      </tr>
                      {invoice.lines.map((line) => (
                        <tr
                          key={line.id}
                          className="border-b border-neutral-200"
                        >
                          <td className="py-2 pr-4">
                            Item — product or service
                          </td>
                          <td className="py-2">
                            {worksheetItem(line, invoice.billingPeriod)} · qty 1
                            × {invoice.currency} {line.amount} · tax{' '}
                            {taxInstruction(invoice.vatRegime)}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-b border-neutral-200">
                        <td className="py-2 pr-4">Additional information</td>
                        <td className="py-2">
                          {additionalInfo(
                            invoice.vatRegime,
                            client?.vatId ?? null,
                          )}
                        </td>
                      </tr>
                      <tr className="border-b border-neutral-200">
                        <td className="py-2 pr-4 font-semibold">
                          Verification — Wise total must read
                        </td>
                        <td className="py-2 font-semibold">
                          {invoice.currency} {invoice.total} (tax{' '}
                          {invoice.currency} {invoice.vat})
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </section>

                <section className="mt-8 border-t border-neutral-200 pt-4">
                  <h2 className="text-lg font-semibold">
                    Record the Wise invoice
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500">
                    After creating it in Wise, record its reference here — the
                    draft locks and moves to sent. Wise's number is the number
                    of record (ADR-019).
                  </p>
                  {sentError !== null && sentError.code !== 'validation' && (
                    <p className="mt-2 text-sm text-red-700" role="alert">
                      {sentError.message}
                    </p>
                  )}
                  <form
                    className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
                    onSubmit={(event) => {
                      event.preventDefault()
                      recordSentMutation.mutate({
                        invoiceId,
                        invoiceNumber: sentForm.invoiceNumber,
                        issuedAt: sentForm.issuedAt,
                      })
                    }}
                  >
                    <div>
                      <label
                        htmlFor="record-invoiceNumber"
                        className="block text-sm font-medium"
                      >
                        Wise invoice number
                      </label>
                      <input
                        id="record-invoiceNumber"
                        required
                        value={sentForm.invoiceNumber}
                        onChange={(event) =>
                          setSentForm((current) => ({
                            ...current,
                            invoiceNumber: event.target.value,
                          }))
                        }
                        placeholder="INV-003"
                        className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                      />
                      <FieldError field="invoiceNumber" issues={sentIssues} />
                    </div>
                    <div>
                      <label
                        htmlFor="record-issuedAt"
                        className="block text-sm font-medium"
                      >
                        Issued on
                      </label>
                      <input
                        id="record-issuedAt"
                        type="date"
                        required
                        value={sentForm.issuedAt}
                        onChange={(event) =>
                          setSentForm((current) => ({
                            ...current,
                            issuedAt: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                      />
                      <FieldError field="issuedAt" issues={sentIssues} />
                    </div>
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={recordSentMutation.isPending}
                        className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
                      >
                        {recordSentMutation.isPending
                          ? 'Recording…'
                          : 'Record as sent'}
                      </button>
                    </div>
                  </form>
                  <div className="mt-6 border-t border-neutral-100 pt-4">
                    <button
                      type="button"
                      disabled={deleteDraftMutation.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Delete this draft? Its lines go with it, and the period unlocks for corrections.',
                          )
                        ) {
                          deleteDraftMutation.mutate()
                        }
                      }}
                      className="rounded border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      {deleteDraftMutation.isPending
                        ? 'Deleting…'
                        : 'Delete draft'}
                      <span className="sr-only">
                        {' '}
                        {invoice.invoiceNumber ?? `#${invoiceId}`}
                      </span>
                    </button>
                    <p className="mt-1 text-xs text-neutral-500">
                      Drafts are working documents — deleting one frees the
                      period for corrections, then re-assemble.
                    </p>
                  </div>
                </section>
              </>
            )}

            {invoice.status === 'sent' && (
              <section className="mt-8 border-t border-neutral-200 pt-4">
                <h2 className="text-lg font-semibold">Mark paid</h2>
                {paidError !== null && (
                  <p className="mt-2 text-sm text-red-700" role="alert">
                    {paidError.message}
                  </p>
                )}
                <form
                  className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
                  onSubmit={(event) => {
                    event.preventDefault()
                    markPaidMutation.mutate({
                      invoiceId,
                      paidAt: paidForm.paidAt,
                    })
                  }}
                >
                  <div>
                    <label
                      htmlFor="paid-paidAt"
                      className="block text-sm font-medium"
                    >
                      Paid on
                    </label>
                    <input
                      id="paid-paidAt"
                      type="date"
                      required
                      value={paidForm.paidAt}
                      onChange={(event) =>
                        setPaidForm((current) => ({
                          ...current,
                          paidAt: event.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <button
                      type="submit"
                      disabled={markPaidMutation.isPending}
                      className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
                    >
                      {markPaidMutation.isPending ? 'Marking…' : 'Mark as paid'}
                    </button>
                  </div>
                </form>
              </section>
            )}
          </>
        )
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
