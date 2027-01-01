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

import {
  createClientFn,
  listClientsFn,
  updateClientFn,
} from '../functions/clients.ts'
import type { clientCreateSchema } from '../functions/schemas.ts'

import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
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
import { Textarea } from '#/components/ui/textarea'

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

  const columns: ColumnDef<ClientRowFromApi>[] = [
    { accessorKey: 'name', header: 'Name' },
    { accessorKey: 'status', header: 'Status' },
    { accessorKey: 'rateTier', header: 'Rate tier' },
    { accessorKey: 'maxDaysPerWeek', header: 'Days/week', sortingFn: 'basic' },
    { accessorKey: 'country', header: 'Country' },
    { id: 'actions', enableSorting: false },
  ]
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold tracking-tight">Clients</h1>

      {clientsQuery.isLoading ? (
        <p className="mt-4 text-muted-foreground">Loading…</p>
      ) : clientsQuery.data && !clientsQuery.data.ok ? (
        <p className="mt-4 text-destructive" role="alert">
          {clientsQuery.data.error.message}
        </p>
      ) : (
        <div className="mt-6 rounded-md border">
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
                  <TableCell className="font-medium">
                    {row.original.name}
                  </TableCell>
                  <TableCell>{row.original.status}</TableCell>
                  <TableCell>{row.original.rateTier}</TableCell>
                  <TableCell>{row.original.maxDaysPerWeek}</TableCell>
                  <TableCell>{row.original.country}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => startEdit(row.original)}
                    >
                      Edit
                      <span className="sr-only"> {row.original.name}</span>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    No clients yet — add the first one below.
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
              {editingId === null
                ? 'Add a client'
                : `Editing client #${editingId}`}
            </CardTitle>
            <CardDescription>
              Rate tier is a display-only label — the signed overflow rate on
              the engagement is what actually bills (ADR-017).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {error !== null && error.code !== 'validation' && (
              <p className="mb-4 text-sm text-destructive" role="alert">
                {error.message}
              </p>
            )}
            <form
              className="grid grid-cols-1 gap-5 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault()
                saveMutation.mutate(form)
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="client-name">Name</Label>
                <Input {...fieldProps('name')} required />
                <FieldError field="name" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-status">Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(value) => setField('status', value)}
                >
                  <SelectTrigger id="client-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="prospect">prospect</SelectItem>
                    <SelectItem value="active">active</SelectItem>
                    <SelectItem value="inactive">inactive</SelectItem>
                  </SelectContent>
                </Select>
                <FieldError field="status" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-rateTier">
                  Rate tier{' '}
                  <span className="font-normal text-muted-foreground">
                    (display only)
                  </span>
                </Label>
                <Select
                  value={form.rateTier}
                  onValueChange={(value) => setField('rateTier', value)}
                >
                  <SelectTrigger id="client-rateTier" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="relationship">relationship</SelectItem>
                    <SelectItem value="market">market</SelectItem>
                  </SelectContent>
                </Select>
                <FieldError field="rateTier" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-maxDaysPerWeek">
                  Max client-days / week
                </Label>
                <Input
                  {...fieldProps('maxDaysPerWeek')}
                  type="number"
                  min={1}
                  max={7}
                  required
                />
                <FieldError field="maxDaysPerWeek" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-vatId">
                  VAT ID{' '}
                  <span className="font-normal text-muted-foreground">
                    (EU B2B only)
                  </span>
                </Label>
                <Input {...fieldProps('vatId')} />
                <FieldError field="vatId" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-country">
                  Country{' '}
                  <span className="font-normal text-muted-foreground">
                    (ISO alpha-2 — drives the VAT regime)
                  </span>
                </Label>
                <Input
                  {...fieldProps('country')}
                  required
                  maxLength={2}
                  className="uppercase"
                />
                <FieldError field="country" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-address">
                  Address{' '}
                  <span className="font-normal text-muted-foreground">
                    (print requirement)
                  </span>
                </Label>
                <Input {...fieldProps('address')} required />
                <FieldError field="address" issues={issues} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="client-currency">Currency</Label>
                <Input {...fieldProps('currency')} required maxLength={3} />
                <FieldError field="currency" issues={issues} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="client-notes">Notes</Label>
                <Textarea {...fieldProps('notes')} rows={2} />
                <FieldError field="notes" issues={issues} />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending
                    ? 'Saving…'
                    : editingId === null
                      ? 'Add client'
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
