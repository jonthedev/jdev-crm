import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import type { z } from 'zod'

import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'

import { listClientsFn } from '../functions/clients.ts'
import { listAllEngagementsFn } from '../functions/engagements.ts'
import { listHoursFn } from '../functions/hours.ts'
import {
  createInvoiceDraftFn,
  listDraftablePeriodsFn,
  listInvoicesFn,
} from '../functions/invoices.ts'
import { getQuarterVatSummaryFn } from '../functions/vat-aangifte.ts'
import type { invoiceDraftCreateSchema } from '../functions/schemas.ts'

type DraftInput = z.infer<typeof invoiceDraftCreateSchema>

type EngagementRow = Extract<
  Awaited<ReturnType<typeof listAllEngagementsFn>>,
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

export const Route = createFileRoute('/')({ component: HomePage })

/** The working month — one clock read, reused for keys, labels and links. */
function currentMonth() {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  return {
    year,
    month,
    key: `${year}-${String(month).padStart(2, '0')}`,
    label: `${MONTH_NAMES[month - 1]} ${year}`,
  }
}

function monthLabelOf(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`
}

/** Whole days since a date — display math, not a money total. */
function daysSince(date: string | null): number | null {
  if (date === null) {
    return null
  }
  const sent = new Date(`${date}T00:00:00`)
  const now = new Date()
  const days = Math.floor((now.getTime() - sent.getTime()) / 86_400_000)
  return Number.isNaN(days) ? null : Math.max(0, days)
}

function HomePage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { year, month, key, label } = currentMonth()
  // The working month's bounds — string-compared against engagement terms
  // (ISO dates compare lexicographically; hours.ts precedent).
  const monthStart = `${key}-01`
  const monthEnd = `${key}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })
  const engagementsQuery = useQuery({
    queryKey: ['engagements', 'all'],
    queryFn: listAllEngagementsFn,
  })
  const invoicesQuery = useQuery({
    queryKey: ['invoices'],
    queryFn: () => listInvoicesFn({ data: {} }),
  })
  const draftableQuery = useQuery({
    queryKey: ['invoices', 'draftable'],
    queryFn: listDraftablePeriodsFn,
  })

  // Same wiring as the invoices screen's one-click draft: assemble server-side,
  // land on the draft detail. Home is another door into the same flow.
  const draftMutation = useMutation({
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

  const clients =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []
  const engagements =
    engagementsQuery.data && engagementsQuery.data.ok
      ? engagementsQuery.data.data
      : []
  const invoices =
    invoicesQuery.data && invoicesQuery.data.ok ? invoicesQuery.data.data : []
  const draftable: DraftablePeriodRow[] =
    draftableQuery.data && draftableQuery.data.ok
      ? draftableQuery.data.data
      : []

  // Only engagements whose term covers the working month belong on this card —
  // ended engagements would otherwise sit here forever at 0.00 h.
  const activeEngagements = engagements.filter(
    (engagement) =>
      engagement.active &&
      engagement.startedAt <= monthEnd &&
      (engagement.endedAt === null || engagement.endedAt >= monthStart),
  )
  const clientNameOf = (clientId: number): string =>
    clients.find((client) => client.id === clientId)?.name ??
    `client #${clientId}`

  const outstanding = invoices
    .filter((invoice) => invoice.status === 'sent')
    .slice()
    .sort((a, b) => (a.issuedAt ?? '').localeCompare(b.issuedAt ?? ''))

  const draftError =
    draftMutation.data && !draftMutation.data.ok
      ? draftMutation.data.error
      : null

  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold">JDev CRM</h1>
      <p className="mt-1 text-sm text-neutral-600">
        The books — clients, engagements, hours, invoices, costs.
      </p>

      <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>This month</CardTitle>
            <CardDescription>
              Logged hours in {label}, for engagements whose term covers the
              month.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {engagementsQuery.isLoading || clientsQuery.isLoading ? (
              <p>Loading…</p>
            ) : engagementsQuery.data && !engagementsQuery.data.ok ? (
              <p className="text-red-700" role="alert">
                {engagementsQuery.data.error.message}
              </p>
            ) : activeEngagements.length === 0 ? (
              <p className="text-neutral-500">
                {engagements.some((engagement) => engagement.active) ? (
                  <>
                    No engagement covers {label} yet — add one on the{' '}
                    <Link to="/engagements" className="text-blue-700 underline">
                      Engagements
                    </Link>{' '}
                    page to start logging.
                  </>
                ) : (
                  <>
                    No active engagements —{' '}
                    <Link to="/engagements" className="text-blue-700 underline">
                      manage engagements
                    </Link>
                    .
                  </>
                )}
              </p>
            ) : (
              activeEngagements.map((engagement) => (
                <ThisMonthEngagement
                  key={engagement.id}
                  engagement={engagement}
                  clientName={clientNameOf(engagement.clientId)}
                  monthKey={key}
                />
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Outstanding invoices</CardTitle>
            <CardDescription>
              Sent and awaiting payment — oldest first, click through for the
              Wise worksheet.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {invoicesQuery.isLoading ? (
              <p>Loading…</p>
            ) : invoicesQuery.data && !invoicesQuery.data.ok ? (
              <p className="text-red-700" role="alert">
                {invoicesQuery.data.error.message}
              </p>
            ) : outstanding.length === 0 ? (
              <p className="text-neutral-500">Nothing outstanding.</p>
            ) : (
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">Outstanding invoices</caption>
                <thead>
                  <tr className="border-b border-neutral-300">
                    <th scope="col" className="py-2 pr-4">
                      Invoice
                    </th>
                    <th scope="col" className="py-2 pr-4">
                      Client
                    </th>
                    <th scope="col" className="py-2 pr-4">
                      Total
                    </th>
                    <th scope="col" className="py-2">
                      Sent
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {outstanding.map((invoice) => {
                    const days = daysSince(invoice.issuedAt)
                    return (
                      <tr
                        key={invoice.id}
                        className="border-b border-neutral-200"
                      >
                        <td className="py-2 pr-4">
                          <Link
                            to="/invoices/$id"
                            params={{ id: String(invoice.id) }}
                            className="text-blue-700 underline"
                          >
                            {invoice.invoiceNumber ?? `draft #${invoice.id}`}
                            <span className="sr-only">
                              {' '}
                              — view invoice{' '}
                              {invoice.invoiceNumber ?? `#${invoice.id}`}
                            </span>
                          </Link>
                        </td>
                        <td className="py-2 pr-4">{invoice.clientName}</td>
                        <td className="py-2 pr-4">
                          {invoice.currency} {invoice.total ?? '—'}
                        </td>
                        <td className="py-2">
                          {days === null
                            ? '—'
                            : days === 0
                              ? 'today'
                              : `${days} day${days === 1 ? '' : 's'} ago`}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ready to invoice</CardTitle>
            <CardDescription>
              Unbilled months with billable hours, per engagement — one click
              assembles the draft (the server computes lines, BTW and totals).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {draftError !== null && (
              <p className="mb-2 text-sm text-red-700" role="alert">
                {draftError.message}
              </p>
            )}
            {draftableQuery.isLoading ? (
              <p>Loading…</p>
            ) : draftableQuery.data && !draftableQuery.data.ok ? (
              <p className="text-red-700" role="alert">
                {draftableQuery.data.error.message}
              </p>
            ) : (
              (() => {
                const actionable = draftable
                  .map((period) => ({
                    period,
                    months: period.months.filter(
                      (draftableMonth) => !draftableMonth.drafted,
                    ),
                  }))
                  .filter((entry) => entry.months.length > 0)
                if (actionable.length === 0) {
                  return (
                    <p className="text-neutral-500">
                      Everything with billable hours is invoiced —{' '}
                      <Link to="/invoices" className="text-blue-700 underline">
                        see all invoices
                      </Link>
                      .
                    </p>
                  )
                }
                return (
                  <div className="space-y-4">
                    {actionable.map(({ period, months }) => (
                      <div key={period.engagementId}>
                        <p className="font-medium">
                          {period.clientName}{' '}
                          <span className="font-normal text-neutral-500">
                            #{period.engagementId}
                          </span>
                        </p>
                        <ul className="mt-1 space-y-1">
                          {months.map((draftableMonth) => (
                            <li
                              key={`${draftableMonth.year}-${draftableMonth.month}`}
                              className="flex items-center justify-between text-sm"
                            >
                              <span>
                                {monthLabelOf(
                                  draftableMonth.year,
                                  draftableMonth.month,
                                )}{' '}
                                · {draftableMonth.hours} h billable
                              </span>
                              <Button
                                size="sm"
                                disabled={draftMutation.isPending}
                                onClick={() =>
                                  draftMutation.mutate({
                                    clientId: period.clientId,
                                    engagementId: period.engagementId,
                                    year: draftableMonth.year,
                                    month: draftableMonth.month,
                                  })
                                }
                              >
                                {draftMutation.isPending
                                  ? 'Assembling…'
                                  : 'Draft it'}
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )
              })()
            )}
          </CardContent>
        </Card>

        <VatQuarterCard />
      </div>
    </main>
  )
}

function VatQuarterCard() {
  // One clock read — the working quarter, tracker's currentMonth pattern.
  const now = new Date()
  const year = now.getFullYear()
  const quarter = Math.floor(now.getMonth() / 3) + 1
  const label = `Q${quarter} ${year}`

  const summaryQuery = useQuery({
    queryKey: ['vat-summary', year, quarter],
    queryFn: () => getQuarterVatSummaryFn({ data: { year, quarter } }),
  })

  const summary =
    summaryQuery.data && summaryQuery.data.ok ? summaryQuery.data.data : null
  const warningCount = summary
    ? summary.warnings.foreignRegimeInvoices.length +
      summary.warnings.verifyBucketCosts.length +
      summary.warnings.straddlingInvoices.length
    : 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>VAT quarter</CardTitle>
        <CardDescription>
          {label} aangifte prep — the app computes the figures, you check and
          file.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {summaryQuery.isLoading ? (
          <p>Loading…</p>
        ) : summaryQuery.data && !summaryQuery.data.ok ? (
          <p className="text-red-700" role="alert">
            {summaryQuery.data.error.message}
          </p>
        ) : summary ? (
          <div className="space-y-2 text-sm">
            <p>
              Net BTW payable (5e):{' '}
              <strong>
                € {summary.figures.section5e.replace(/\.00$/, '')}
              </strong>
            </p>
            {warningCount > 0 ? (
              <p className="text-amber-700" role="status">
                {warningCount} item{warningCount === 1 ? '' : 's'} need
                attention before filing.
              </p>
            ) : (
              <p className="text-neutral-500">No warnings for this quarter.</p>
            )}
            <Link
              to="/vat"
              search={{ year, quarter }}
              className="inline-block text-blue-700 underline"
            >
              Open the aangifte prep
              <span className="sr-only"> for {label}</span>
            </Link>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function ThisMonthEngagement({
  engagement,
  clientName,
  monthKey,
}: {
  engagement: EngagementRow
  clientName: string
  monthKey: string
}) {
  // `monthKey` is `YYYY-MM` — split for the contract's numeric year/month.
  const entryYear = Number(monthKey.slice(0, 4))
  const entryMonth = Number(monthKey.slice(5, 7))
  const hoursQuery = useQuery({
    queryKey: ['hours', engagement.id, monthKey],
    queryFn: () =>
      listHoursFn({
        data: {
          engagementId: engagement.id,
          year: entryYear,
          month: entryMonth,
        },
      }),
  })

  const entries =
    hoursQuery.data && hoursQuery.data.ok ? hoursQuery.data.data.entries : []
  const warnings =
    hoursQuery.data && hoursQuery.data.ok ? hoursQuery.data.data.warnings : []
  // Covered-pool state only — day-cap and invoiced notices live on the tracker.
  const poolWarning = warnings.find((warning) =>
    warning.startsWith('covered pool exceeded'),
  )

  // Month rollup of returned rows — display only, not money (tracker
  // precedent: integer cents, rendered back to 2 decimals).
  let billableCents = 0
  let giftCents = 0
  for (const entry of entries) {
    const cents = Math.round(Number(entry.hours) * 100)
    if (entry.kind === 'gift') {
      giftCents += cents
    } else {
      billableCents += cents
    }
  }

  return (
    <div className="border-b border-neutral-200 pb-4 last:border-b-0 last:pb-0">
      <p className="font-medium" title={`Engagement #${engagement.id}`}>
        {clientName}
      </p>
      <p className="mt-0.5 text-sm text-neutral-500">
        {engagement.coveredHoursMo !== null
          ? `${engagement.coveredHoursMo} h per month covered`
          : 'Pay as you go'}
      </p>
      {hoursQuery.isLoading ? (
        <p className="mt-1 text-sm text-neutral-500">Loading…</p>
      ) : hoursQuery.data && !hoursQuery.data.ok ? (
        <p className="mt-1 text-sm text-red-700" role="alert">
          {hoursQuery.data.error.message}
        </p>
      ) : entries.length === 0 ? (
        <p className="mt-1 text-sm text-neutral-500">
          No hours logged yet this month.
        </p>
      ) : (
        <p className="mt-1 text-sm">
          <strong>{(billableCents / 100).toFixed(2)}</strong> h billable,{' '}
          {(giftCents / 100).toFixed(2)} h gift
        </p>
      )}
      {poolWarning !== undefined && (
        <p className="mt-1 text-sm text-amber-700" role="status">
          {poolWarning}
        </p>
      )}
      <Link
        to="/engagements/$id"
        params={{ id: String(engagement.id) }}
        search={{ month: monthKey }}
        className="mt-1 inline-block text-sm text-blue-700 underline"
      >
        Open the tracker
        <span className="sr-only">
          {' '}
          for {clientName} engagement #{engagement.id}, {monthKey}
        </span>
      </Link>
    </div>
  )
}
