import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { getQuarterVatSummaryFn } from '../functions/vat-aangifte.ts'
import { listClientsFn } from '../functions/clients.ts'

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'

type VatSummary = Extract<
  Awaited<ReturnType<typeof getQuarterVatSummaryFn>>,
  { ok: true }
>['data']

type ClientRow = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

export const Route = createFileRoute('/vat')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { year: number; quarter: number } => {
    // The router JSON-parses search values (router-core searchParams.ts):
    // `?year=2026` arrives as the NUMBER 2026. Gating on `typeof === 'string'`
    // made every real URL fail its guard and 307 to the fallback quarter (the
    // Q4-exam nav bug, 2027-01). So: coerce with Number(), bound-check, and
    // return numbers — output then equals the parsed input for valid URLs and
    // the router never rewrites them. (The tracker's `2027-01` survives the
    // old string guard only because it can't JSON-parse.)
    const now = new Date()
    const fallback = {
      year: now.getFullYear(),
      quarter: Math.floor(now.getMonth() / 3) + 1,
    }
    const toInt = (raw: unknown, min: number, max: number): number | null => {
      const value = typeof raw === 'string' ? Number(raw) : raw
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= min &&
        value <= max
        ? value
        : null
    }
    return {
      year: toInt(search.year, 1000, 9999) ?? fallback.year,
      quarter: toInt(search.quarter, 1, 4) ?? fallback.quarter,
    }
  },
  component: VatPage,
})

function shiftQuarter(
  year: number,
  quarter: number,
  delta: number,
): { year: number; quarter: number } {
  const index = year * 4 + (quarter - 1) + delta
  return { year: Math.floor(index / 4), quarter: (index % 4) + 1 }
}

/** The portal takes whole euros — the contract's figures already are; drop the .00 for display only. */
function portalFigure(money: string): string {
  return money.replace(/\.00$/, '')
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

/** `2027-01-04` → `04 JAN 2027` — months as text, no locale tricks (costs precedent). */
function formatDate(date: string): string {
  const day = date.slice(8, 10)
  const month = Number(date.slice(5, 7))
  if (Number.isNaN(month) || month < 1 || month > 12) {
    return date
  }
  return `${day} ${MONTHS_SHORT[month - 1]} ${date.slice(0, 4)}`
}

function VatPage() {
  const { year, quarter } = Route.useSearch()
  const summaryQuery = useQuery({
    queryKey: ['vat-summary', year, quarter],
    queryFn: () => getQuarterVatSummaryFn({ data: { year, quarter } }),
  })
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
  })

  const clients: ClientRow[] =
    clientsQuery.data && clientsQuery.data.ok ? clientsQuery.data.data : []
  function clientName(clientId: number): string {
    const client = clients.find((row) => row.id === clientId)
    return client === undefined ? `Client #${clientId}` : client.name
  }

  const prev = shiftQuarter(year, quarter, -1)
  const next = shiftQuarter(year, quarter, 1)

  return (
    <main className="mx-auto max-w-5xl p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold">
          Btw-aangifte prep — Q{quarter} {year}
        </h1>
        <nav className="flex gap-4 text-sm" aria-label="Quarter navigation">
          <Link
            to="/vat"
            search={{ year: prev.year, quarter: prev.quarter }}
            className="text-blue-700 underline"
          >
            ← Q{prev.quarter} {prev.year}
          </Link>
          <Link
            to="/vat"
            search={{ year: next.year, quarter: next.quarter }}
            className="text-blue-700 underline"
          >
            Q{next.quarter} {next.year} →
          </Link>
        </nav>
      </div>
      <p className="mt-1 text-sm text-neutral-600">
        The app computes the figures from the books; you check them and file by
        hand (DigiD → Mijn Belastingdienst Zakelijk).
      </p>

      {summaryQuery.isLoading || clientsQuery.isLoading ? (
        <p className="mt-6">Loading…</p>
      ) : summaryQuery.data && !summaryQuery.data.ok ? (
        <div className="mt-6">
          <p className="text-red-700" role="alert">
            {summaryQuery.data.error.message}
          </p>
          {summaryQuery.data.error.code === 'internal' && (
            <p className="mt-1 text-sm text-neutral-500">
              A books-consistency rule refused this quarter — the exact reason
              is in the app log.
            </p>
          )}
        </div>
      ) : summaryQuery.data ? (
        <VatContent summary={summaryQuery.data.data} clientName={clientName} />
      ) : null}
    </main>
  )
}

function VatContent({
  summary,
  clientName,
}: {
  summary: VatSummary
  clientName: (clientId: number) => string
}) {
  return (
    <>
      <VatWarnings summary={summary} />
      <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
        <SectionOneA summary={summary} clientName={clientName} />
        <SectionFourA summary={summary} />
        <SectionFiveB summary={summary} />
        <TotalsCard summary={summary} />
      </div>
      <PortalChecklist summary={summary} />
    </>
  )
}

function VatWarnings({ summary }: { summary: VatSummary }) {
  const { foreignRegimeInvoices, verifyBucketCosts, straddlingInvoices } =
    summary.warnings
  if (
    foreignRegimeInvoices.length === 0 &&
    verifyBucketCosts.length === 0 &&
    straddlingInvoices.length === 0
  ) {
    return (
      <p className="mt-4 text-sm text-neutral-500" role="status">
        No warnings for this quarter.
      </p>
    )
  }
  return (
    <div className="mt-4 space-y-3" role="status">
      {foreignRegimeInvoices.length > 0 && (
        <div className="rounded-md border border-amber-300 p-4">
          <p className="font-medium text-amber-700">
            Foreign-regime invoices — sections 3a/3b are NOT computed
          </p>
          <p className="mt-1 text-sm text-amber-700">
            These invoices do not figure in 1a. File their sections by hand per
            the runbook — never silent.
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {foreignRegimeInvoices.map((invoice) => (
              <li key={invoice.id}>
                {invoice.invoiceNumber ?? `#${invoice.id}`} ·{' '}
                {invoice.vatRegime} · issued{' '}
                {formatDate(invoice.issuedAt ?? '')} · {invoice.totalExVat} ex
                BTW
              </li>
            ))}
          </ul>
        </div>
      )}
      {verifyBucketCosts.length > 0 && (
        <div className="rounded-md border border-amber-300 p-4">
          <p className="font-medium text-amber-700">
            Verify these — zero BTW, not flagged reverse-charge
          </p>
          <p className="mt-1 text-sm text-amber-700">
            A forgotten flag can silently short the 4a filing. Confirm each:
            flag it on the costs screen, or file it outside 4a on purpose.
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {verifyBucketCosts.map((cost) => (
              <li key={cost.id}>
                {formatDate(cost.date)} · {cost.description} ·{' '}
                {cost.amountExVat} ex BTW
              </li>
            ))}
          </ul>
        </div>
      )}
      {straddlingInvoices.length > 0 && (
        <div className="rounded-md border border-amber-300 p-4">
          <p className="font-medium text-amber-700">Straddling invoices</p>
          <p className="mt-1 text-sm text-amber-700">
            Issued this quarter, work month in another — the factuurdatum
            governs (ADR-022), so they figure HERE.
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {straddlingInvoices.map((invoice) => (
              <li key={invoice.id}>
                {invoice.invoiceNumber ?? `#${invoice.id}`} · issued{' '}
                {formatDate(invoice.issuedAt ?? '')} · work month{' '}
                {invoice.billingPeriod.slice(0, 7)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function SourceRows({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm text-blue-700">
        {label}
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}

function SectionOneA({
  summary,
  clientName,
}: {
  summary: VatSummary
  clientName: (clientId: number) => string
}) {
  const { figures, derivation, sources, warnings } = summary
  const straddlerIds = new Set(
    warnings.straddlingInvoices.map((invoice) => invoice.id),
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle>1a — Supplies/services at the high rate</CardTitle>
        <CardDescription>
          Sent/paid NL invoices by factuurdatum — credits net in.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Revenue (base)</dt>
            <dd className="font-mono">{portalFigure(figures.section1aBase)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>BTW</dt>
            <dd className="font-mono">{portalFigure(figures.section1aVat)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-neutral-500">
          Base exact {derivation.sum1aBase} →{' '}
          {portalFigure(figures.section1aBase)} · BTW exact{' '}
          {derivation.sum1aVat} → {portalFigure(figures.section1aVat)} (whole
          euros, half away from zero)
        </p>
        <SourceRows
          label={`${sources.invoices1a.length} source invoice${
            sources.invoices1a.length === 1 ? '' : 's'
          }`}
        >
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">1a source invoices</caption>
            <thead>
              <tr className="border-b border-neutral-300">
                <th scope="col" className="py-1 pr-3">
                  Invoice
                </th>
                <th scope="col" className="py-1 pr-3">
                  Client
                </th>
                <th scope="col" className="py-1 pr-3">
                  Issued
                </th>
                <th scope="col" className="py-1 pr-3">
                  Work month
                </th>
                <th scope="col" className="py-1 pr-3">
                  Ex BTW
                </th>
                <th scope="col" className="py-1">
                  BTW
                </th>
              </tr>
            </thead>
            <tbody>
              {sources.invoices1a.map((invoice) => (
                <tr key={invoice.id} className="border-b border-neutral-200">
                  <td className="py-1 pr-3">
                    {invoice.invoiceNumber ?? `#${invoice.id}`}
                  </td>
                  <td className="py-1 pr-3">{clientName(invoice.clientId)}</td>
                  <td className="py-1 pr-3">
                    {invoice.issuedAt === null
                      ? '—'
                      : formatDate(invoice.issuedAt)}
                  </td>
                  <td className="py-1 pr-3">
                    {invoice.billingPeriod.slice(0, 7)}
                    {straddlerIds.has(invoice.id) && (
                      <span className="text-amber-700"> · straddler</span>
                    )}
                  </td>
                  <td className="py-1 pr-3">{invoice.totalExVat}</td>
                  <td className="py-1">{invoice.vat}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SourceRows>
      </CardContent>
    </Card>
  )
}

function SectionFourA({ summary }: { summary: VatSummary }) {
  const { figures, derivation, sources } = summary
  return (
    <Card>
      <CardHeader>
        <CardTitle>4a — Services from countries outside the EU</CardTitle>
        <CardDescription>
          Reverse-charge costs (btw verlegd) — the self-assessment is computed,
          never stored.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Revenue (base)</dt>
            <dd className="font-mono">{portalFigure(figures.section4aBase)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>BTW (self-assessed)</dt>
            <dd className="font-mono">{portalFigure(figures.section4aVat)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-neutral-500">
          Exact {derivation.sum4aBase} × 21% = {derivation.selfAssessmentExact}{' '}
          → {portalFigure(figures.section4aVat)}
        </p>
        <SourceRows
          label={`${sources.costs4a.length} reverse-charge cost${
            sources.costs4a.length === 1 ? '' : 's'
          }`}
        >
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">4a source costs</caption>
            <thead>
              <tr className="border-b border-neutral-300">
                <th scope="col" className="py-1 pr-3">
                  Date
                </th>
                <th scope="col" className="py-1 pr-3">
                  Description
                </th>
                <th scope="col" className="py-1">
                  Ex BTW
                </th>
              </tr>
            </thead>
            <tbody>
              {sources.costs4a.map((cost) => (
                <tr key={cost.id} className="border-b border-neutral-200">
                  <td className="py-1 pr-3">{formatDate(cost.date)}</td>
                  <td className="py-1 pr-3">{cost.description}</td>
                  <td className="py-1">{cost.amountExVat}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SourceRows>
      </CardContent>
    </Card>
  )
}

function SectionFiveB({ summary }: { summary: VatSummary }) {
  const { figures, derivation, sources } = summary
  return (
    <Card>
      <CardHeader>
        <CardTitle>5b — Input tax (voorbelasting)</CardTitle>
        <CardDescription>
          BTW paid on the quarter's costs, plus the 4a self-assessment —
          exact-sum-then-rounded (ADR-022).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Input tax</dt>
            <dd className="font-mono">{portalFigure(figures.section5b)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-neutral-500">
          {derivation.sumCostsVat} (BTW on costs) +{' '}
          {derivation.selfAssessmentExact} (self-assessment) →{' '}
          {portalFigure(figures.section5b)}
        </p>
        <SourceRows
          label={`${sources.costs5b.length} cost${
            sources.costs5b.length === 1 ? '' : 's'
          } in the quarter`}
        >
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">5b source costs</caption>
            <thead>
              <tr className="border-b border-neutral-300">
                <th scope="col" className="py-1 pr-3">
                  Date
                </th>
                <th scope="col" className="py-1 pr-3">
                  Description
                </th>
                <th scope="col" className="py-1">
                  BTW paid
                </th>
              </tr>
            </thead>
            <tbody>
              {sources.costs5b.map((cost) => (
                <tr key={cost.id} className="border-b border-neutral-200">
                  <td className="py-1 pr-3">{formatDate(cost.date)}</td>
                  <td className="py-1 pr-3">{cost.description}</td>
                  <td className="py-1">{cost.vat}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SourceRows>
      </CardContent>
    </Card>
  )
}

function TotalsCard({ summary }: { summary: VatSummary }) {
  const { figures } = summary
  return (
    <Card>
      <CardHeader>
        <CardTitle>5a / 5e — the portal's auto-totals</CardTitle>
        <CardDescription>
          Computed from the ROUNDED entered figures — the portal's own
          arithmetic (ADR-022).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>5a — BTW due (1a BTW + 4a BTW)</dt>
            <dd className="font-mono">{portalFigure(figures.section5a)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>5e — total payable (5a − 5b)</dt>
            <dd className="font-mono font-bold">
              € {portalFigure(figures.section5e)}
            </dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-neutral-500">
          A negative 5e is a refund. 5c equals 5e while 5d (KOR reduction) is
          blank.
        </p>
      </CardContent>
    </Card>
  )
}

function PortalChecklist({ summary }: { summary: VatSummary }) {
  const { figures, warnings } = summary
  const hasForeign = warnings.foreignRegimeInvoices.length > 0
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Portal checklist — entry order</CardTitle>
        <CardDescription>
          Mijn Belastingdienst Zakelijk → Btw → Btw-aangifte → the quarter. Copy
          each figure as shown; “auto” fields are the portal's own arithmetic —
          type nothing there.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="space-y-2 text-sm">
          <li>
            1a high rate — revenue{' '}
            <span className="font-mono">
              {portalFigure(figures.section1aBase)}
            </span>{' '}
            · BTW{' '}
            <span className="font-mono">
              {portalFigure(figures.section1aVat)}
            </span>
          </li>
          <li>1b through 2a — leave blank</li>
          <li>
            3a–3c — leave blank
            {hasForeign && (
              <span className="text-amber-700">
                {' '}
                — EXCEPT the foreign-regime work in the warning above: file it
                per the runbook
              </span>
            )}
          </li>
          <li>
            4a services from outside the EU — revenue{' '}
            <span className="font-mono">
              {portalFigure(figures.section4aBase)}
            </span>{' '}
            · BTW{' '}
            <span className="font-mono">
              {portalFigure(figures.section4aVat)}
            </span>
          </li>
          <li>4b — leave blank</li>
          <li>
            5a BTW due — auto:{' '}
            <span className="font-mono">{portalFigure(figures.section5a)}</span>
          </li>
          <li>
            5b input tax —{' '}
            <span className="font-mono">{portalFigure(figures.section5b)}</span>
          </li>
          <li>5c subtotal — auto-calculated by the portal</li>
          <li>5d KOR reduction — leave blank</li>
          <li>
            5e total payable — auto:{' '}
            <span className="font-mono">{portalFigure(figures.section5e)}</span>{' '}
            then submit and pay per the runbook
          </li>
        </ol>
      </CardContent>
    </Card>
  )
}
