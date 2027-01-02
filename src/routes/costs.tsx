import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import type { ColumnDef, SortingState } from '@tanstack/react-table'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { z } from 'zod'

import { splitVatInclusive } from '../domain/vat-aangifte.ts'
import {
  createCostFn,
  deleteCostFn,
  listCostsFn,
  updateCostFn,
} from '../functions/costs.ts'
import { listClientsFn } from '../functions/clients.ts'
import type { costCreateSchema } from '../functions/schemas.ts'

import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { Checkbox } from '#/components/ui/checkbox'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

// The schema's INPUT type: `reverseCharge` may be omitted and defaults false
// server-side (expand-only contract, ADR-022) — the form gains the flag in 2a-iii.
type CostCreateInput = z.input<typeof costCreateSchema>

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
  reverseCharge: boolean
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
  reverseCharge: false,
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

/** The contract's money shape — the ÷1.21 split input accepts only what the schema would. */
const MONEY_PATTERN = /^-?\d+(\.\d{1,2})?$/

export const Route = createFileRoute('/costs')({
  component: CostsPage,
})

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

/** Money strings sort numerically, never lexically ("9.00" < "85.00"). */
function byNumeric(columnId: string) {
  return (
    rowA: { getValue: (id: string) => unknown },
    rowB: { getValue: (id: string) => unknown },
  ): number =>
    Number(rowA.getValue(columnId) ?? 0) - Number(rowB.getValue(columnId) ?? 0)
}

function byIsoDate(columnId: string) {
  return (
    rowA: { getValue: (id: string) => unknown },
    rowB: { getValue: (id: string) => unknown },
  ): number =>
    String(rowA.getValue(columnId) ?? '').localeCompare(
      String(rowB.getValue(columnId) ?? ''),
    )
}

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
  const [editingId, setEditingId] = useState<number | null>(null)
  // Ephemeral helper input — never part of the payload (ADR-022 cost entry).
  const [totalIncl, setTotalIncl] = useState('')

  const saveMutation = useMutation({
    mutationFn: async (input: CostCreateInput) => {
      if (editingId === null) {
        return createCostFn({ data: input })
      }
      return updateCostFn({ data: { id: editingId, ...input } })
    },
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['costs'] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      resetForm()
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteCostFn({ data: { id } }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['costs'] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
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

  const saveError =
    saveMutation.data && !saveMutation.data.ok ? saveMutation.data.error : null
  const issues = new Map(
    (saveError?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )
  const deleteError =
    deleteMutation.data && !deleteMutation.data.ok
      ? deleteMutation.data.error
      : null

  function resetForm(): void {
    setForm({ ...EMPTY_FORM })
    setEditingId(null)
    setTotalIncl('')
  }

  /** Runbook rule 1: paste a VAT-inclusive total, get the ex/BTW split (tested ÷1.21, ADR-022). */
  function applyTotalInclVat(total: string): void {
    if (!MONEY_PATTERN.test(total)) {
      return
    }
    const { amountExVat, vat } = splitVatInclusive(total)
    setForm((current) => ({ ...current, amountExVat, vat }))
  }

  function startEdit(cost: CostRow): void {
    setEditingId(cost.id)
    setTotalIncl('')
    setForm({
      date: cost.date,
      description: cost.description,
      category: cost.category,
      amountExVat: cost.amountExVat,
      vat: cost.vat,
      reverseCharge: cost.reverseCharge,
      clientId: cost.clientId,
      reimbursable: cost.reimbursable,
      receiptRef: cost.receiptRef ?? '',
    })
  }

  /** A new cost with borrowed values — for recurring subscriptions. */
  function startDuplicate(cost: CostRow): void {
    setEditingId(null)
    setTotalIncl('')
    setForm({
      date: '',
      description: cost.description,
      category: cost.category,
      amountExVat: cost.amountExVat,
      vat: cost.vat,
      reverseCharge: cost.reverseCharge,
      clientId: cost.clientId,
      reimbursable: cost.reimbursable,
      receiptRef: cost.receiptRef ?? '',
    })
  }

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    saveMutation.mutate({
      date: form.date,
      description: form.description,
      category: form.category,
      amountExVat: form.amountExVat,
      vat: form.vat,
      reverseCharge: form.reverseCharge,
      clientId: form.clientId,
      reimbursable: form.clientId !== null && form.reimbursable,
      receiptRef: form.receiptRef === '' ? null : form.receiptRef,
    })
  }

  const columns: ColumnDef<CostRow>[] = [
    {
      accessorKey: 'date',
      header: 'Date',
      sortingFn: byIsoDate('date'),
      cell: ({ row }) => formatDate(row.original.date),
    },
    { accessorKey: 'description', header: 'Description' },
    { accessorKey: 'category', header: 'Category' },
    {
      accessorKey: 'amountExVat',
      header: 'Ex VAT',
      sortingFn: byNumeric('amountExVat'),
    },
    { accessorKey: 'vat', header: 'BTW', sortingFn: byNumeric('vat') },
    {
      id: 'client',
      header: 'Client',
      accessorFn: (row) => clientName(row.clientId),
    },
    {
      accessorKey: 'reimbursable',
      header: 'Reimb.',
      sortingFn: 'basic',
      cell: ({ row }) => (row.original.reimbursable ? 'reimbursable' : '—'),
    },
    { id: 'actions', enableSorting: false },
  ]
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    data: costs,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold tracking-tight">Costs</h1>
      <p className="mt-2 text-sm text-neutral-600">
        The expense ledger — feeds the quarterly BTW filing; reimbursable costs
        surface on the client's next invoice (ADR-007).
      </p>

      {deleteError !== null && (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {deleteError.message}
        </p>
      )}

      {costsQuery.isLoading ? (
        <p className="mt-4 text-muted-foreground">Loading…</p>
      ) : costsQuery.data && !costsQuery.data.ok ? (
        <p className="mt-4 text-destructive" role="alert">
          {costsQuery.data.error.message}
        </p>
      ) : (
        <div className="mt-4 rounded-md border">
          <Table>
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
                  <TableCell>{formatDate(row.original.date)}</TableCell>
                  <TableCell className="font-medium">
                    {row.original.description}
                  </TableCell>
                  <TableCell>{row.original.category}</TableCell>
                  <TableCell>{row.original.amountExVat}</TableCell>
                  <TableCell>{row.original.vat}</TableCell>
                  <TableCell>{clientName(row.original.clientId)}</TableCell>
                  <TableCell>
                    {row.original.reimbursable ? 'reimbursable' : '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => startEdit(row.original)}
                      >
                        Edit
                        <span className="sr-only">
                          {' '}
                          {row.original.description}
                        </span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => startDuplicate(row.original)}
                      >
                        Duplicate
                        <span className="sr-only">
                          {' '}
                          {row.original.description}
                        </span>
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={deleteMutation.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Delete "${row.original.description}" (${row.original.date})?`,
                            )
                          ) {
                            deleteMutation.mutate(row.original.id)
                          }
                        }}
                      >
                        Delete
                        <span className="sr-only">
                          {' '}
                          {row.original.description}
                        </span>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {costs.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="text-muted-foreground">
                    No costs recorded yet — add the first one below.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {clientsQuery.data && clientsQuery.data.ok && (
        <Card className="mt-10">
          <CardHeader>
            <CardTitle>
              {editingId === null ? 'Add a cost' : `Editing cost #${editingId}`}
            </CardTitle>
            <CardDescription>
              Record what the receipt says — cost BTW is incurred, recorded
              as-is. Billed costs (already on an invoice) cannot be edited or
              deleted.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {saveError !== null && saveError.code !== 'validation' && (
              <p className="mb-4 text-sm text-destructive" role="alert">
                {saveError.message}
              </p>
            )}
            <form
              className="grid grid-cols-1 gap-5 sm:grid-cols-2"
              onSubmit={submit}
            >
              <div className="space-y-1.5">
                <Label htmlFor="cost-date">Date</Label>
                <Input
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
                />
                <FieldError field="date" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-description">Description</Label>
                <Input
                  id="cost-description"
                  required
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                />
                <FieldError field="description" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-category">Category</Label>
                <Select
                  value={form.category}
                  onValueChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      category: value as CostForm['category'],
                    }))
                  }
                >
                  <SelectTrigger id="cost-category" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((category) => (
                      <SelectItem key={category} value={category}>
                        {category}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError field="category" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-receiptRef">
                  Receipt reference{' '}
                  <span className="font-normal text-muted-foreground">
                    (optional)
                  </span>
                </Label>
                <Input
                  id="cost-receiptRef"
                  value={form.receiptRef}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      receiptRef: event.target.value,
                    }))
                  }
                />
                <FieldError field="receiptRef" issues={issues} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm text-muted-foreground">
                  Entry rules (the aangifte reads this ledger): a 21% NL invoice
                  → ex VAT + 21% BTW · a foreign-currency invoice with 21% NL
                  BTW → paste the exact EUR paid into “Total incl. BTW” and both
                  fields fill (÷1.21) · a non-EU service without BTW → exact
                  EUR, BTW 0, tick reverse-charge.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-amountExVat">Amount ex VAT</Label>
                <Input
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
                />
                <FieldError field="amountExVat" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-vat">
                  BTW paid{' '}
                  <span className="font-normal text-muted-foreground">
                    (0 for reverse-charge)
                  </span>
                </Label>
                <Input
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
                />
                <FieldError field="vat" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-reverseCharge">
                  Reverse-charge{' '}
                  <span className="font-normal text-muted-foreground">
                    (non-EU supplier, btw verlegd)
                  </span>
                </Label>
                <div className="pt-1">
                  <Checkbox
                    id="cost-reverseCharge"
                    checked={form.reverseCharge}
                    onCheckedChange={(checked) =>
                      setForm((current) => ({
                        ...current,
                        reverseCharge: checked === true,
                      }))
                    }
                  />
                </div>
                <FieldError field="reverseCharge" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-totalIncl">
                  Total incl. BTW{' '}
                  <span className="font-normal text-muted-foreground">
                    (optional — fills both fields, ÷1.21)
                  </span>
                </Label>
                <Input
                  id="cost-totalIncl"
                  type="number"
                  step="any"
                  min="0"
                  value={totalIncl}
                  onChange={(event) => {
                    const value = event.target.value
                    setTotalIncl(value)
                    applyTotalInclVat(value)
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-client">
                  Client link{' '}
                  <span className="font-normal text-muted-foreground">
                    (none = business expense)
                  </span>
                </Label>
                <Select
                  value={
                    form.clientId === null ? 'none' : String(form.clientId)
                  }
                  onValueChange={(value) => {
                    const linked = value !== 'none'
                    const nextId = Number.parseInt(value, 10)
                    setForm((current) => ({
                      ...current,
                      clientId:
                        linked && Number.isInteger(nextId) ? nextId : null,
                      reimbursable: linked ? current.reimbursable : false,
                    }))
                  }}
                >
                  <SelectTrigger id="cost-client" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      — none (business expense) —
                    </SelectItem>
                    {clients.map((client) => (
                      <SelectItem key={client.id} value={String(client.id)}>
                        {client.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError field="clientId" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cost-reimbursable">
                  Reimbursable to the client{' '}
                  <span className="font-normal text-muted-foreground">
                    (needs a client link)
                  </span>
                </Label>
                <div className="pt-1">
                  <Checkbox
                    id="cost-reimbursable"
                    checked={form.clientId !== null && form.reimbursable}
                    disabled={form.clientId === null}
                    onCheckedChange={(checked) =>
                      setForm((current) => ({
                        ...current,
                        reimbursable: checked === true,
                      }))
                    }
                  />
                </div>
                <FieldError field="reimbursable" issues={issues} />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending
                    ? 'Saving…'
                    : editingId === null
                      ? 'Add cost'
                      : 'Save changes'}
                </Button>
                {editingId !== null && (
                  <Button type="button" variant="outline" onClick={resetForm}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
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
    <p className="text-sm text-destructive" role="alert">
      {message}
    </p>
  )
}
