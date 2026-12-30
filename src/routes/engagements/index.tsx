import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import type { z } from 'zod'

import { listClientsFn } from '../../functions/clients.ts'
import {
  createEngagementFn,
  listAllEngagementsFn,
} from '../../functions/engagements.ts'
import type { engagementCreateSchema } from '../../functions/schemas.ts'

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
      ? 'pay-as-you-go'
      : `retainer ${engagement.currency} ${engagement.retainerAmount} / ${engagement.coveredHoursMo ?? '—'} h covered`
  return `${covered} · overflow ${engagement.currency} ${engagement.overflowRate}/h · ${engagement.active ? 'active' : 'closed'}`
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
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">Engagements</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Pick an engagement to log its hours.
      </p>

      {engagementsQuery.isLoading || clientsQuery.isLoading ? (
        <p className="mt-4">Loading…</p>
      ) : engagementsQuery.data && !engagementsQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {engagementsQuery.data.error.message}
        </p>
      ) : clientsQuery.data && !clientsQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {clientsQuery.data.error.message}
        </p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left text-sm">
          <caption className="sr-only">Engagements</caption>
          <thead>
            <tr className="border-b border-neutral-300">
              <th scope="col" className="py-2 pr-4">
                Client
              </th>
              <th scope="col" className="py-2 pr-4">
                Term
              </th>
              <th scope="col" className="py-2 pr-4">
                Terms
              </th>
              <th scope="col" className="py-2" />
            </tr>
          </thead>
          <tbody>
            {engagements.map((engagement) => (
              <tr
                key={engagement.id}
                className="border-b border-neutral-200 align-top"
              >
                <td className="py-2 pr-4">{clientName(engagement.clientId)}</td>
                <td className="py-2 pr-4">
                  {formatDate(engagement.startedAt)} →{' '}
                  {engagement.endedAt === null
                    ? 'open'
                    : formatDate(engagement.endedAt)}
                </td>
                <td className="py-2 pr-4">{termsSummary(engagement)}</td>
                <td className="py-2 text-right">
                  <Link
                    to="/engagements/$id"
                    params={{ id: String(engagement.id) }}
                    search={{ month: currentMonth() }}
                    className="rounded border border-neutral-400 px-2 py-1 hover:bg-neutral-100"
                  >
                    Hours
                    <span className="sr-only">
                      {' '}
                      — {clientName(engagement.clientId)} #{engagement.id}
                    </span>
                  </Link>
                </td>
              </tr>
            ))}
            {engagements.length === 0 && (
              <tr>
                <td colSpan={4} className="py-4 text-neutral-500">
                  No engagements yet — add one for a client below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {clientsQuery.data && clientsQuery.data.ok && (
        <section className="mt-10 border-t border-neutral-200 pt-6">
          <h2 className="text-lg font-semibold">New engagement</h2>
          <p className="mt-1 text-sm text-neutral-500">
            Terms are immutable (ADR-017) — a later rate change is a new
            engagement, not an edit.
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
              <div className="sm:col-span-2">
                <label
                  htmlFor="engagement-client"
                  className="block text-sm font-medium"
                >
                  Client
                </label>
                <select
                  id="engagement-client"
                  required
                  value={form.clientId === null ? '' : String(form.clientId)}
                  onChange={(event) => {
                    const nextId = Number.parseInt(event.target.value, 10)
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
                  htmlFor="engagement-startedAt"
                  className="block text-sm font-medium"
                >
                  Start date
                </label>
                <input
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
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                />
                <FieldError field="startedAt" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="engagement-endedAt"
                  className="block text-sm font-medium"
                >
                  End date{' '}
                  <span className="font-normal text-neutral-500">
                    (optional — leave open while running)
                  </span>
                </label>
                <input
                  id="engagement-endedAt"
                  type="date"
                  value={form.endedAt}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      endedAt: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                />
                <FieldError field="endedAt" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="engagement-overflowRate"
                  className="block text-sm font-medium"
                >
                  Overflow rate{' '}
                  <span className="font-normal text-neutral-500">
                    (per hour — the single rate, ADR-017)
                  </span>
                </label>
                <input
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
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                />
                <FieldError field="overflowRate" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="engagement-currency"
                  className="block text-sm font-medium"
                >
                  Currency
                </label>
                <input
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
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1 uppercase"
                />
                <FieldError field="currency" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="engagement-retainerAmount"
                  className="block text-sm font-medium"
                >
                  Retainer amount{' '}
                  <span className="font-normal text-neutral-500">
                    (optional — leave empty for pay-as-you-go)
                  </span>
                </label>
                <input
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
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                />
                <FieldError field="retainerAmount" issues={issues} />
              </div>
              <div>
                <label
                  htmlFor="engagement-coveredHoursMo"
                  className="block text-sm font-medium"
                >
                  Covered hours / month{' '}
                  <span className="font-normal text-neutral-500">
                    (optional — hours the retainer covers)
                  </span>
                </label>
                <input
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
                  className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
                />
                <FieldError field="coveredHoursMo" issues={issues} />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
                >
                  {createMutation.isPending ? 'Adding…' : 'Add engagement'}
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
