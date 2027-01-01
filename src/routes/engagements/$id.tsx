import { useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { z } from 'zod'

import { listClientsFn } from '../../functions/clients.ts'
import { listAllEngagementsFn } from '../../functions/engagements.ts'
import {
  createHoursEntryFn,
  deleteHoursEntryFn,
  listHoursFn,
} from '../../functions/hours.ts'
import type { hoursEntryCreateSchema } from '../../functions/schemas.ts'

type HoursEntryInput = z.infer<typeof hoursEntryCreateSchema>

type EngagementRow = Extract<
  Awaited<ReturnType<typeof listAllEngagementsFn>>,
  { ok: true }
>['data'][number]

type ClientRow = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

type HoursRow = Extract<
  Awaited<ReturnType<typeof listHoursFn>>,
  { ok: true }
>['data']['entries'][number]

interface HoursForm {
  date: string
  hours: string
  kind: 'billable' | 'gift'
  note: string
}

const EMPTY_FORM: HoursForm = {
  date: '',
  hours: '',
  kind: 'billable',
  note: '',
}

// 'YYYY-MM' — validated, never trusted raw (AGENTS.md: parse, don't assume)
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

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

export const Route = createFileRoute('/engagements/$id')({
  validateSearch: (search: Record<string, unknown>): { month: string } => {
    const raw = typeof search.month === 'string' ? search.month : ''
    return { month: MONTH_PATTERN.test(raw) ? raw : currentMonth() }
  },
  component: HoursTrackerPage,
})

function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const index = year * 12 + (monthNumber - 1) + delta
  const nextYear = Math.floor(index / 12)
  const nextMonth = (index % 12) + 1
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return `${MONTH_NAMES[monthNumber - 1]} ${year}`
}

function monthOfDate(date: string): string {
  return date.slice(0, 7)
}

/** `2027-01-04` → `04 JAN 2027` — months as text, no locale tricks. */
function formatDate(date: string): string {
  const day = date.slice(8, 10)
  const month = Number(date.slice(5, 7))
  return `${day} ${MONTH_NAMES[month - 1].slice(0, 3)} ${date.slice(0, 4)}`
}

/** Calendar grid for the month: Monday-first (the day-cap week), null = blank cell. */
function calendarCells(month: string): (string | null)[] {
  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, monthNumber - 1, 1))
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(`${month}-${String(day).padStart(2, '0')}`)
  }
  while (cells.length % 7 !== 0) {
    cells.push(null)
  }
  return cells
}

function termsSummary(engagement: EngagementRow): string {
  const covered =
    engagement.retainerAmount === null
      ? 'pay-as-you-go'
      : `retainer ${engagement.currency} ${engagement.retainerAmount} / ${engagement.coveredHoursMo ?? '—'} h covered`
  const window = `${formatDate(engagement.startedAt)} → ${
    engagement.endedAt === null ? 'open' : formatDate(engagement.endedAt)
  }`
  return `${covered} · overflow ${engagement.currency} ${engagement.overflowRate}/h · ${engagement.active ? 'active' : 'closed'} · term ${window}`
}

function HoursTrackerPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { id } = Route.useParams()
  const { month } = Route.useSearch()

  const engagementId = Number.parseInt(id, 10)
  const validId = Number.isInteger(engagementId) && engagementId > 0
  const [year, monthNumber] = month.split('-').map(Number)

  const engagementsQuery = useQuery({
    queryKey: ['engagements', 'all'],
    queryFn: listAllEngagementsFn,
  })
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })
  const hoursQuery = useQuery({
    queryKey: ['hours', engagementId, month],
    queryFn: () =>
      listHoursFn({ data: { engagementId, year, month: monthNumber } }),
    enabled: validId,
  })

  const [form, setForm] = useState<HoursForm>({ ...EMPTY_FORM })

  const createMutation = useMutation({
    mutationFn: (input: HoursEntryInput) => createHoursEntryFn({ data: input }),
    onSuccess: (result, input) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['hours', engagementId] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      // Keep the date sticky — the calendar-driven loop is click → hours →
      // submit, click the next day.
      setForm((current) => ({ ...EMPTY_FORM, date: current.date }))
      // The entry belongs to its date's month — follow it there so it shows.
      if (monthOfDate(input.date) !== month) {
        navigate({
          to: '/engagements/$id',
          params: { id: String(engagementId) },
          search: { month: monthOfDate(input.date) },
        })
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (entryId: number) =>
      deleteHoursEntryFn({ data: { id: entryId } }),
    onSuccess: (result) => {
      if (!result.ok) {
        return
      }
      queryClient.invalidateQueries({ queryKey: ['hours', engagementId] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
    },
  })

  const engagements: EngagementRow[] =
    engagementsQuery.data && engagementsQuery.data.ok
      ? engagementsQuery.data.data
      : []
  const clients: ClientRow[] =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []
  const entries: HoursRow[] =
    hoursQuery.data && hoursQuery.data.ok ? hoursQuery.data.data.entries : []
  const engagement = engagements.find((row) => row.id === engagementId)

  // Day totals for the calendar — display rollup of returned rows (not money).
  const dayTotals = new Map<string, { billable: number; gift: number }>()
  for (const entry of entries) {
    const cents = Math.round(Number(entry.hours) * 100)
    const current = dayTotals.get(entry.date) ?? { billable: 0, gift: 0 }
    if (entry.kind === 'gift') {
      current.gift += cents
    } else {
      current.billable += cents
    }
    dayTotals.set(entry.date, current)
  }

  const weeks: (string | null)[][] = []
  const cells = calendarCells(month)
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7))
  }

  function inTerm(date: string): boolean {
    if (engagement === undefined) {
      return true // unknown engagement — the server guard still refuses
    }
    return (
      date >= engagement.startedAt &&
      (engagement.endedAt === null || date <= engagement.endedAt)
    )
  }

  function clientName(clientId: number): string {
    const client = clients.find((row) => row.id === clientId)
    return client === undefined ? `Client #${clientId}` : client.name
  }

  const groups = groupEngagementsByClient(engagements, clientName)

  const createError =
    createMutation.data && !createMutation.data.ok
      ? createMutation.data.error
      : null
  const issues = new Map(
    (createError?.issues ?? []).map((issue) => [issue.path, issue.message]),
  )
  const deleteError =
    deleteMutation.data && !deleteMutation.data.ok
      ? deleteMutation.data.error
      : null

  if (!validId) {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <h1 className="text-2xl font-bold">Hours</h1>
        <p className="mt-4 text-red-700" role="alert">
          Invalid engagement id: {id}
        </p>
        <Link
          to="/engagements"
          className="mt-2 inline-block text-blue-700 underline"
        >
          Back to engagements
        </Link>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">
        Hours —{' '}
        {engagement === undefined
          ? `Engagement #${engagementId}`
          : clientName(engagement.clientId)}
      </h1>
      {engagement !== undefined && (
        <p className="mt-2 text-sm text-neutral-600">
          {termsSummary(engagement)}
        </p>
      )}
      {engagementsQuery.data && !engagementsQuery.data.ok && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {engagementsQuery.data.error.message}
        </p>
      )}
      {engagementsQuery.isSuccess && engagement === undefined && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          Engagement #{engagementId} does not exist.
        </p>
      )}

      {engagements.length > 0 && (
        <div className="mt-4">
          <label
            htmlFor="engagement-picker"
            className="block text-sm font-medium"
          >
            Engagement
          </label>
          <select
            id="engagement-picker"
            className="mt-1 w-full max-w-md rounded border border-neutral-400 px-2 py-1"
            value={engagement === undefined ? '' : String(engagementId)}
            onChange={(event) => {
              const nextId = Number.parseInt(event.target.value, 10)
              if (Number.isInteger(nextId) && nextId > 0) {
                navigate({
                  to: '/engagements/$id',
                  params: { id: String(nextId) },
                  search: { month },
                })
              }
            }}
          >
            {groups.map((group) => (
              <optgroup key={group.clientId} label={group.label}>
                {group.items.map((row) => (
                  <option key={row.id} value={String(row.id)}>
                    #{row.id} · started {row.startedAt} ·{' '}
                    {row.active ? 'active' : 'closed'}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <nav className="mt-6 flex items-center gap-4" aria-label="Month">
        <Link
          to="/engagements/$id"
          params={{ id }}
          search={{ month: shiftMonth(month, -1) }}
          className="rounded border border-neutral-400 px-2 py-1 hover:bg-neutral-100"
        >
          ← Previous
        </Link>
        <span className="font-semibold" aria-current="page">
          {monthLabel(month)}
        </span>
        <Link
          to="/engagements/$id"
          params={{ id }}
          search={{ month: shiftMonth(month, 1) }}
          className="rounded border border-neutral-400 px-2 py-1 hover:bg-neutral-100"
        >
          Next →
        </Link>
      </nav>

      {hoursQuery.data?.ok &&
        hoursQuery.data.data.warnings.map((warning) => (
          <p
            key={warning}
            className="mt-4 text-sm text-amber-700"
            role="status"
          >
            {warning}
          </p>
        ))}

      <table className="mt-4 w-full table-fixed border-collapse text-sm">
        <caption className="sr-only">
          Calendar for {monthLabel(month)} — click a day to log its hours
        </caption>
        <thead>
          <tr className="border-b border-neutral-300">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
              <th
                key={day}
                scope="col"
                className="py-1 text-center text-xs font-medium text-neutral-500"
              >
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, weekIndex) => (
            <tr key={weekIndex}>
              {week.map((date, dayIndex) => (
                <td
                  key={dayIndex}
                  className="border border-neutral-200 p-0 align-top"
                >
                  {date === null ? null : inTerm(date) ? (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((current) => ({ ...current, date }))
                      }
                      className="flex min-h-16 w-full flex-col p-1 text-left hover:bg-neutral-100"
                    >
                      <span className="text-xs text-neutral-500">
                        {Number(date.slice(8))}
                      </span>
                      {(dayTotals.get(date)?.billable ?? 0) > 0 && (
                        <span className="text-sm font-semibold">
                          {((dayTotals.get(date)?.billable ?? 0) / 100).toFixed(
                            2,
                          )}
                        </span>
                      )}
                      {(dayTotals.get(date)?.gift ?? 0) > 0 && (
                        <span className="text-xs text-emerald-700">
                          {((dayTotals.get(date)?.gift ?? 0) / 100).toFixed(2)}{' '}
                          gift
                        </span>
                      )}
                    </button>
                  ) : (
                    <div
                      className="flex min-h-16 w-full flex-col p-1 text-neutral-300"
                      aria-disabled="true"
                    >
                      <span className="text-xs">{Number(date.slice(8))}</span>
                    </div>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {deleteError !== null && (
        <p className="mt-4 text-sm text-red-700" role="alert">
          {deleteError.message}
        </p>
      )}

      {hoursQuery.isLoading ? (
        <p className="mt-4">Loading…</p>
      ) : hoursQuery.data && !hoursQuery.data.ok ? (
        <p className="mt-4 text-red-700" role="alert">
          {hoursQuery.data.error.message}
        </p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left text-sm">
          <caption className="sr-only">
            Hours entries for {monthLabel(month)}
          </caption>
          <thead>
            <tr className="border-b border-neutral-300">
              <th scope="col" className="py-2 pr-4">
                Date
              </th>
              <th scope="col" className="py-2 pr-4">
                Hours
              </th>
              <th scope="col" className="py-2 pr-4">
                Kind
              </th>
              <th scope="col" className="py-2 pr-4">
                Note
              </th>
              <th scope="col" className="py-2" />
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className="border-b border-neutral-200">
                <td className="py-2 pr-4">{formatDate(entry.date)}</td>
                <td className="py-2 pr-4">{entry.hours}</td>
                <td className="py-2 pr-4">{entry.kind}</td>
                <td className="py-2 pr-4">{entry.note ?? '—'}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    className="rounded border border-neutral-400 px-2 py-1 hover:bg-neutral-100 disabled:opacity-50"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete ${entry.hours} h logged on ${entry.date}?`,
                        )
                      ) {
                        deleteMutation.mutate(entry.id)
                      }
                    }}
                  >
                    Delete
                    <span className="sr-only">
                      {' '}
                      {entry.hours} h on {formatDate(entry.date)}
                    </span>
                  </button>
                </td>
              </tr>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-neutral-500">
                  No hours logged for {monthLabel(month)} yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      <section className="mt-10 border-t border-neutral-200 pt-6">
        <h2 className="text-lg font-semibold">Log hours</h2>
        {createError !== null && createError.code !== 'validation' && (
          <p className="mt-2 text-sm text-red-700" role="alert">
            {createError.message}
          </p>
        )}
        <form
          className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            createMutation.mutate({
              engagementId,
              date: form.date,
              hours: form.hours,
              kind: form.kind,
              note: form.note === '' ? null : form.note,
            })
          }}
        >
          <div>
            <label htmlFor="hours-date" className="block text-sm font-medium">
              Date
            </label>
            <input
              id="hours-date"
              type="date"
              required
              min={engagement === undefined ? undefined : engagement.startedAt}
              max={
                engagement === undefined || engagement.endedAt === null
                  ? undefined
                  : engagement.endedAt
              }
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
            <label htmlFor="hours-hours" className="block text-sm font-medium">
              Hours{' '}
              <span className="font-normal text-neutral-500">
                (worked on this date — per day, max 24)
              </span>
            </label>
            <input
              id="hours-hours"
              type="number"
              step="any"
              min="0"
              max="24"
              required
              value={form.hours}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  hours: event.target.value,
                }))
              }
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="hours" issues={issues} />
          </div>
          <div>
            <label htmlFor="hours-kind" className="block text-sm font-medium">
              Kind
            </label>
            <select
              id="hours-kind"
              value={form.kind}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  kind: event.target.value as HoursForm['kind'],
                }))
              }
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            >
              <option value="billable">billable</option>
              <option value="gift">gift (labeled gift — never billed)</option>
            </select>
            <FieldError field="kind" issues={issues} />
          </div>
          <div>
            <label htmlFor="hours-note" className="block text-sm font-medium">
              Note{' '}
              <span className="font-normal text-neutral-500">(optional)</span>
            </label>
            <input
              id="hours-note"
              value={form.note}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  note: event.target.value,
                }))
              }
              className="mt-1 w-full rounded border border-neutral-400 px-2 py-1"
            />
            <FieldError field="note" issues={issues} />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {createMutation.isPending ? 'Logging…' : 'Log hours'}
            </button>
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

function groupEngagementsByClient(
  engagements: EngagementRow[],
  nameOf: (clientId: number) => string,
): { clientId: number; label: string; items: EngagementRow[] }[] {
  const byClient = new Map<
    number,
    { clientId: number; label: string; items: EngagementRow[] }
  >()
  for (const row of engagements) {
    const group = byClient.get(row.clientId)
    if (group !== undefined) {
      group.items.push(row)
    } else {
      byClient.set(row.clientId, {
        clientId: row.clientId,
        label: nameOf(row.clientId),
        items: [row],
      })
    }
  }
  return [...byClient.values()]
}
