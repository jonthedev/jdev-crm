import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import type { z } from 'zod'

import { listClientsFn } from '../../functions/clients.ts'
import {
  closeEngagementFn,
  createEngagementFn,
  listAllEngagementsFn,
} from '../../functions/engagements.ts'
import type { engagementCreateSchema } from '../../functions/schemas.ts'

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

type EngagementCreateInput = z.infer<typeof engagementCreateSchema>

type EngagementRow = Extract<
  Awaited<ReturnType<typeof listAllEngagementsFn>>,
  { ok: true }
>['data'][number]

type ClientRow = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

interface EngagementForm {
  clientId: number | null
  retainerAmount: string
  coveredHoursMo: string
  overflowRate: string
  currency: string
  startedAt: string
  endedAt: string
}

const EMPTY_FORM: EngagementForm = {
  clientId: null,
  retainerAmount: '',
  coveredHoursMo: '',
  overflowRate: '',
  currency: 'EUR',
  startedAt: '',
  endedAt: '',
}

export const Route = createFileRoute('/engagements/')({
  component: EngagementsIndexPage,
})

function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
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

function termsSummary(engagement: EngagementRow): string {
  const covered =
    engagement.retainerAmount === null
      ? 'pay as you go'
      : `retainer ${engagement.currency} ${engagement.retainerAmount} / ${engagement.coveredHoursMo ?? '—'} h covered`
  return `${covered}, overflow ${engagement.currency} ${engagement.overflowRate}/h`
}

/** Badge state for the status column — dates live in the Term column. */
function statusOf(engagement: EngagementRow): {
  label: string
  className: string
} {
  if (!engagement.active) {
    return {
      label: 'Inactive',
      className: 'text-muted-foreground border-neutral-300',
    }
  }
  return { label: 'Active', className: 'text-emerald-700 border-emerald-300' }
}

function EngagementsIndexPage() {
  const queryClient = useQueryClient()
  const engagementsQuery = useQuery({
    queryKey: ['engagements', 'all'],
    queryFn: listAllEngagementsFn,
  })
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })

  const [form, setForm] = useState<EngagementForm>({ ...EMPTY_FORM })

  const createMutation = useMutation({
    mutationFn: (input: EngagementCreateInput) =>
      createEngagementFn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['engagements', 'all'] })
      queryClient.invalidateQueries({
        queryKey: ['engagements', result.data.clientId],
      })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      setForm({ ...EMPTY_FORM })
    },
  })

  // Deactivate / reactivate — reversible; ended engagements keep their history.
  const statusMutation = useMutation({
    mutationFn: (input: { id: number; active: boolean }) =>
      closeEngagementFn({ data: { id: input.id, active: input.active } }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['engagements', 'all'] })
      queryClient.invalidateQueries({
        queryKey: ['engagements', result.data.clientId],
      })
    },
  })

  const engagements: EngagementRow[] =
    engagementsQuery.data && engagementsQuery.data.ok
      ? engagementsQuery.data.data
      : []
  const clients: ClientRow[] =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []

  function clientName(clientId: number): string {
    const client = clients.find((row) => row.id === clientId)
    return client === undefined ? `Client #${clientId}` : client.name
  }

  const createError =
    createMutation.data && !createMutation.data.ok
      ? createMutation.data.error
      : null
  const statusError =
    statusMutation.data && !statusMutation.data.ok
      ? statusMutation.data.error
      : null
  const issues = new Map(
    (createError?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (form.clientId === null) {
      return
    }
    createMutation.mutate({
      clientId: form.clientId,
      retainerAmount: form.retainerAmount === '' ? null : form.retainerAmount,
      coveredHoursMo:
        form.coveredHoursMo === '' ? null : Number(form.coveredHoursMo),
      overflowRate: form.overflowRate,
      currency: form.currency,
      startedAt: form.startedAt,
      endedAt: form.endedAt === '' ? null : form.endedAt,
    })
  }

  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold tracking-tight">Engagements</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Pick an engagement to log its hours.
      </p>

      {statusError !== null && (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {statusError.message}
        </p>
      )}

      {engagementsQuery.isLoading || clientsQuery.isLoading ? (
        <p className="mt-4 text-muted-foreground">Loading…</p>
      ) : engagementsQuery.data && !engagementsQuery.data.ok ? (
        <p className="mt-4 text-destructive" role="alert">
          {engagementsQuery.data.error.message}
        </p>
      ) : clientsQuery.data && !clientsQuery.data.ok ? (
        <p className="mt-4 text-destructive" role="alert">
          {clientsQuery.data.error.message}
        </p>
      ) : (
        <div className="mt-4 rounded-md border">
          <Table>
            <caption className="sr-only">Engagements</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Term</TableHead>
                <TableHead>Terms</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {engagements.map((engagement) => {
                const status = statusOf(engagement)
                return (
                  <TableRow
                    key={engagement.id}
                    className={`align-top ${engagement.active ? '' : 'opacity-60'}`}
                  >
                    <TableCell className="font-medium">
                      {clientName(engagement.clientId)}
                    </TableCell>
                    <TableCell>
                      {formatDate(engagement.startedAt)} →{' '}
                      {engagement.endedAt === null
                        ? 'open'
                        : formatDate(engagement.endedAt)}
                    </TableCell>
                    <TableCell>{termsSummary(engagement)}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-xs ${status.className}`}
                      >
                        {status.label}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to="/engagements/$id"
                            params={{ id: String(engagement.id) }}
                            search={{ month: currentMonth() }}
                          >
                            Hours
                            <span className="sr-only">
                              {' '}
                              — {clientName(engagement.clientId)} #
                              {engagement.id}
                            </span>
                          </Link>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({
                              id: engagement.id,
                              active: !engagement.active,
                            })
                          }
                        >
                          {engagement.active ? 'Deactivate' : 'Reactivate'}
                          <span className="sr-only">
                            {' '}
                            {engagement.active
                              ? 'deactivate'
                              : 'reactivate'}{' '}
                            {clientName(engagement.clientId)} #{engagement.id}
                          </span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
              {engagements.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-muted-foreground">
                    No engagements yet — add one for a client below.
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
            <CardTitle>New engagement</CardTitle>
            <CardDescription>
              Terms are immutable — a later rate change is a new engagement, not
              an edit.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {createError !== null && createError.code !== 'validation' && (
              <p className="mb-4 text-sm text-destructive" role="alert">
                {createError.message}
              </p>
            )}
            {clients.length === 0 ? (
              <p className="text-muted-foreground">
                No clients yet —{' '}
                <Link to="/clients" className="text-blue-700 underline">
                  add a client
                </Link>{' '}
                first.
              </p>
            ) : (
              <form
                className="grid grid-cols-1 gap-5 sm:grid-cols-2"
                onSubmit={submit}
              >
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="engagement-client">Client</Label>
                  <Select
                    required
                    value={form.clientId === null ? '' : String(form.clientId)}
                    onValueChange={(value) => {
                      const nextId = Number.parseInt(value, 10)
                      const client = clients.find((row) => row.id === nextId)
                      setForm((current) => ({
                        ...current,
                        clientId: Number.isInteger(nextId) ? nextId : null,
                        currency:
                          client === undefined
                            ? current.currency
                            : client.currency,
                      }))
                    }}
                  >
                    <SelectTrigger id="engagement-client" className="w-full">
                      <SelectValue placeholder="Select a client…" />
                    </SelectTrigger>
                    <SelectContent>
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
                  <Label htmlFor="engagement-startedAt">Start date</Label>
                  <Input
                    id="engagement-startedAt"
                    type="date"
                    required
                    value={form.startedAt}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        startedAt: event.target.value,
                      }))
                    }
                  />
                  <FieldError field="startedAt" issues={issues} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="engagement-endedAt">
                    End date{' '}
                    <span className="font-normal text-muted-foreground">
                      (optional — leave open while running)
                    </span>
                  </Label>
                  <Input
                    id="engagement-endedAt"
                    type="date"
                    value={form.endedAt}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        endedAt: event.target.value,
                      }))
                    }
                  />
                  <FieldError field="endedAt" issues={issues} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="engagement-overflowRate">
                    Overflow rate{' '}
                    <span className="font-normal text-muted-foreground">
                      (per hour — the single rate, ADR-017)
                    </span>
                  </Label>
                  <Input
                    id="engagement-overflowRate"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={form.overflowRate}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        overflowRate: event.target.value,
                      }))
                    }
                  />
                  <FieldError field="overflowRate" issues={issues} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="engagement-currency">Currency</Label>
                  <Input
                    id="engagement-currency"
                    required
                    maxLength={3}
                    value={form.currency}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        currency: event.target.value,
                      }))
                    }
                    className="uppercase"
                  />
                  <FieldError field="currency" issues={issues} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="engagement-retainerAmount">
                    Retainer amount{' '}
                    <span className="font-normal text-muted-foreground">
                      (optional — leave empty for pay-as-you-go)
                    </span>
                  </Label>
                  <Input
                    id="engagement-retainerAmount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={form.retainerAmount}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        retainerAmount: event.target.value,
                      }))
                    }
                  />
                  <FieldError field="retainerAmount" issues={issues} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="engagement-coveredHoursMo">
                    Covered hours / month{' '}
                    <span className="font-normal text-muted-foreground">
                      (optional — hours the retainer covers)
                    </span>
                  </Label>
                  <Input
                    id="engagement-coveredHoursMo"
                    type="number"
                    step="1"
                    min="1"
                    value={form.coveredHoursMo}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        coveredHoursMo: event.target.value,
                      }))
                    }
                  />
                  <FieldError field="coveredHoursMo" issues={issues} />
                </div>
                <div className="flex gap-2 sm:col-span-2">
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? 'Adding…' : 'Add engagement'}
                  </Button>
                </div>
              </form>
            )}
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
    <p className="mt-1 text-sm text-destructive" role="alert">
      {message}
    </p>
  )
}
