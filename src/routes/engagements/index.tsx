import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { listClientsFn } from '../../functions/clients.ts'
import { listAllEngagementsFn } from '../../functions/engagements.ts'

type EngagementRow = Extract<
  Awaited<ReturnType<typeof listAllEngagementsFn>>,
  { ok: true }
>['data'][number]

type ClientRow = Extract<
  Awaited<ReturnType<typeof listClientsFn>>,
  { ok: true }
>['data'][number]

export const Route = createFileRoute('/engagements/')({
  component: EngagementsIndexPage,
})

function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function termsSummary(engagement: EngagementRow): string {
  const covered =
    engagement.retainerAmount === null
      ? 'pay-as-you-go'
      : `retainer ${engagement.currency} ${engagement.retainerAmount} / ${engagement.coveredHoursMo ?? '—'} h covered`
  return `${covered} · overflow ${engagement.currency} ${engagement.overflowRate}/h · ${engagement.active ? 'active' : 'closed'}`
}

function EngagementsIndexPage() {
  const engagementsQuery = useQuery({
    queryKey: ['engagements', 'all'],
    queryFn: listAllEngagementsFn,
  })
  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: listClientsFn,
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
                Started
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
                <td className="py-2 pr-4">{engagement.startedAt}</td>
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
                  No engagements yet — add one for a client first.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </main>
  )
}
