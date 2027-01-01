import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import type { ColumnDef, SortingState } from '@tanstack/react-table'
import type { z } from 'zod'

import {
  createInvoiceDraftFn,
  listDraftablePeriodsFn,
  listInvoicesFn,
} from '../../functions/invoices.ts'
import type { invoiceDraftCreateSchema } from '../../functions/schemas.ts'

import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

type DraftInput = z.infer<typeof invoiceDraftCreateSchema>

type InvoiceRow = Extract<
  Awaited<ReturnType<typeof listInvoicesFn>>,
  { ok: true }
>['data'][number]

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

/** Money strings sort numerically, never lexically ("9.00" < "85.00"). */
function byNumeric(columnId: string) {
  return (
    rowA: { getValue: (id: string) => unknown },
    rowB: { getValue: (id: string) => unknown },
  ): number =>
    Number(rowA.getValue(columnId) ?? 0) - Number(rowB.getValue(columnId) ?? 0)
}

/** ISO date strings sort chronologically (no alphanumeric chunking). */
function byIsoDate(columnId: string) {
  return (
    rowA: { getValue: (id: string) => unknown },
    rowB: { getValue: (id: string) => unknown },
  ): number =>
    String(rowA.getValue(columnId) ?? '').localeCompare(
      String(rowB.getValue(columnId) ?? ''),
    )
}

/** Drafts (number still NULL) sort after every minted number. */
function byInvoiceNumber(
  rowA: { getValue: (id: string) => unknown },
  rowB: { getValue: (id: string) => unknown },
): number {
  const a = rowA.getValue('invoiceNumber')
  const b = rowB.getValue('invoiceNumber')
  if (a === null || a === undefined) {
    return 1
  }
  if (b === null || b === undefined) {
    return -1
  }
  return String(a).localeCompare(String(b))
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

  const invoices: InvoiceRow[] =
    invoicesQuery.data && invoicesQuery.data.ok ? invoicesQuery.data.data : []
  const draftable: DraftablePeriodRow[] =
    draftableQuery.data && draftableQuery.data.ok
      ? draftableQuery.data.data
      : []

  const columns: ColumnDef<InvoiceRow>[] = [
    {
      accessorKey: 'invoiceNumber',
      header: 'Number',
      sortingFn: byInvoiceNumber,
      cell: ({ row }) => row.original.invoiceNumber ?? '—',
    },
    { accessorKey: 'clientName', header: 'Client' },
    {
      accessorKey: 'billingPeriod',
      header: 'Period',
      sortingFn: byIsoDate('billingPeriod'),
      cell: ({ row }) => monthLabel(row.original.billingPeriod),
    },
    { accessorKey: 'status', header: 'Status' },
    {
      accessorKey: 'total',
      header: 'Total',
      sortingFn: byNumeric('total'),
      cell: ({ row }) =>
        `${row.original.currency} ${row.original.total ?? '—'}`,
    },
    { id: 'actions', enableSorting: false },
  ]
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    data: invoices,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  function trackerMonth(period: DraftablePeriodRow): string {
    const latest = period.months.at(-1)
    if (latest !== undefined) {
      return `${latest.year}-${String(latest.month).padStart(2, '0')}`
    }
    return period.startedAt.slice(0, 7)
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold tracking-tight">Invoices</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Calculated here, delivered via Wise (ADR-019) — the draft tells you
        exactly what to enter.
      </p>

      {invoicesQuery.isLoading ? (
        <p className="mt-4 text-muted-foreground">Loading…</p>
      ) : invoicesQuery.data && !invoicesQuery.data.ok ? (
        <p className="mt-4 text-destructive" role="alert">
          {invoicesQuery.data.error.message}
        </p>
      ) : (
        <div className="mt-4 rounded-md border">
          <Table>
            <caption className="sr-only">Invoices</caption>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sortable = header.column.getCanSort()
                    const sorted = header.column.getIsSorted()
                    return (
                      <TableHead
                        key={header.id}
                        aria-sort={
                          sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : 'none'
                        }
                      >
                        {sortable ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex items-center gap-1 hover:text-neutral-950"
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                            <span
                              aria-hidden="true"
                              className="text-neutral-400"
                            >
                              {sorted === 'asc'
                                ? '▲'
                                : sorted === 'desc'
                                  ? '▼'
                                  : '↕'}
                            </span>
                          </button>
                        ) : (
                          flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )
                        )}
                      </TableHead>
                    )
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">
                    {row.original.invoiceNumber ?? '—'}
                  </TableCell>
                  <TableCell>{row.original.clientName}</TableCell>
                  <TableCell>
                    {monthLabel(row.original.billingPeriod)}
                  </TableCell>
                  <TableCell>{row.original.status}</TableCell>
                  <TableCell>
                    {row.original.currency} {row.original.total ?? '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to="/invoices/$id"
                        params={{ id: String(row.original.id) }}
                      >
                        View
                        <span className="sr-only">
                          {' '}
                          invoice{' '}
                          {row.original.invoiceNumber ??
                            `draft #${row.original.id}`}
                        </span>
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {invoices.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    No invoices yet — draft the first one below.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {draftableQuery.data && draftableQuery.data.ok && (
        <Card className="mt-10">
          <CardHeader>
            <CardTitle>Ready to invoice</CardTitle>
            <CardDescription>
              Months holding billable hours, per engagement — the server
              assembles lines, BTW and totals; you cannot pick an empty period.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {createError !== null && (
              <p className="mb-2 text-sm text-destructive" role="alert">
                {createError.message}
              </p>
            )}

            {draftable.length === 0 ? (
              <p className="text-muted-foreground">
                No engagements yet —{' '}
                <Link to="/engagements" className="text-blue-700 underline">
                  add one
                </Link>{' '}
                first.
              </p>
            ) : (
              draftable.map((period) => (
                <section key={period.engagementId} className="mt-6 first:mt-2">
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
                            <Button
                              size="sm"
                              disabled={createMutation.isPending}
                              onClick={() =>
                                createMutation.mutate({
                                  clientId: period.clientId,
                                  engagementId: period.engagementId,
                                  year: month.year,
                                  month: month.month,
                                })
                              }
                            >
                              {createMutation.isPending
                                ? 'Assembling…'
                                : 'Draft it'}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </main>
  )
}
