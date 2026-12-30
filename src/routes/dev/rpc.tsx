import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import {
  createClientFn,
  getClientFn,
  listClientsFn,
  updateClientFn,
} from '../../functions/clients.ts'
import {
  createEngagementFn,
  deleteEngagementFn,
  listAllEngagementsFn,
  listEngagementsFn,
} from '../../functions/engagements.ts'
import {
  createHoursEntryFn,
  deleteHoursEntryFn,
  listHoursFn,
} from '../../functions/hours.ts'
import {
  createCostFn,
  deleteCostFn,
  listCostsFn,
  listUnbilledReimbursableCostsFn,
} from '../../functions/costs.ts'
import {
  createInvoiceDraftFn,
  getInvoiceFn,
  listInvoicesFn,
  sendInvoiceFn,
} from '../../functions/invoices.ts'

interface StepResult {
  name: string
  payload: unknown
}

export const Route = createFileRoute('/dev/rpc')({
  component: RpcVerificationPage,
})

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

async function runSequence(
  append: (name: string, payload: unknown) => void,
): Promise<void> {
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const stamp = now.toISOString().slice(11, 19).replaceAll(':', '')

  // 1 — read on the current ledger
  append('1. listClientsFn', await listClientsFn())

  // 2 — client lifecycle
  const created = await createClientFn({
    data: {
      name: `RPC Smoke ${stamp}`,
      status: 'active',
      rateTier: 'relationship',
      maxDaysPerWeek: 3,
      vatId: null,
      country: 'NL',
      address: 'RPC Smokestraat 1, Amsterdam',
      currency: 'EUR',
      notes: 'synthetic — created by /dev/rpc',
    },
  })
  append('2. createClientFn', created)
  if (!created.ok) {
    append('ABORTED — client creation failed; dependent steps skipped', null)
    return
  }
  const clientId = created.data.id
  append('2. getClientFn', await getClientFn({ data: { id: clientId } }))
  append(
    '2. updateClientFn',
    await updateClientFn({
      data: { id: clientId, notes: 'rpc smoke — updated' },
    }),
  )
  append('2. listClientsFn (after create)', await listClientsFn())

  // 3 — engagements
  const engagement = await createEngagementFn({
    data: {
      clientId,
      retainerAmount: '2500.00',
      coveredHoursMo: 10,
      overflowRate: '85.00',
      currency: 'EUR',
      startedAt: today,
      endedAt: null,
    },
  })
  append('3. createEngagementFn', engagement)
  if (!engagement.ok) {
    append(
      'ABORTED — engagement creation failed; dependent steps skipped',
      null,
    )
    return
  }
  const engagementId = engagement.data.id
  append(
    '3. listEngagementsFn',
    await listEngagementsFn({ data: { id: clientId } }),
  )
  append('3. listAllEngagementsFn', await listAllEngagementsFn())

  // 4 — hours: 12h billable + 2h gift against a 10h pool → 10 covered + 2 overflow
  const billable = await createHoursEntryFn({
    data: {
      engagementId,
      date: today,
      hours: '12.00',
      kind: 'billable',
      note: null,
    },
  })
  append('4. createHoursEntryFn (billable 12h)', billable)
  const gift = await createHoursEntryFn({
    data: {
      engagementId,
      date: today,
      hours: '2.00',
      kind: 'gift',
      note: 'rpc gift',
    },
  })
  append('4. createHoursEntryFn (gift 2h)', gift)
  append(
    '4. listHoursFn',
    await listHoursFn({ data: { engagementId, year, month } }),
  )

  // 5 — costs
  const cost = await createCostFn({
    data: {
      date: today,
      description: 'RPC smoke reimbursable tooling',
      category: 'tooling',
      amountExVat: '120.00',
      vat: '25.20',
      clientId,
      reimbursable: true,
      receiptRef: 'RPC-001',
    },
  })
  append('5. createCostFn', cost)
  append('5. listCostsFn', await listCostsFn({ data: { clientId } }))
  append(
    '5. listUnbilledReimbursableCostsFn',
    await listUnbilledReimbursableCostsFn({ data: { id: clientId } }),
  )

  // 6 — draft assembly + reads
  const draft = await createInvoiceDraftFn({
    data: { clientId, engagementId, year, month },
  })
  append('6. createInvoiceDraftFn', draft)
  append(
    '6. getInvoiceFn',
    await getInvoiceFn({ data: { invoiceId: draft.ok ? draft.data.id : -1 } }),
  )
  append('6. listInvoicesFn', await listInvoicesFn({ data: { clientId } }))

  // 7 — send: gapless number, then the double-send refusal
  const invoiceId = draft.ok ? draft.data.id : -1
  append(
    '7. sendInvoiceFn (number minted)',
    await sendInvoiceFn({ data: { invoiceId } }),
  )
  append(
    '7. sendInvoiceFn AGAIN (domain refusal expected)',
    await sendInvoiceFn({ data: { invoiceId } }),
  )

  // 8 — bad input: the validation envelope
  append(
    '8. createHoursEntryFn (negative hours — validation expected)',
    await createHoursEntryFn({
      data: {
        engagementId,
        date: today,
        hours: '-3.00',
        kind: 'billable',
        note: null,
      },
    }),
  )

  // 9 — cleanup: hours + engagement delete cleanly; the cost is RESTRICTed
  // (billed once, ADR-018) and the client stays (the sent invoice references
  // it). The sent invoice itself cannot be deleted — trigger, by design.
  if (billable.ok) {
    append(
      '9. deleteHoursEntryFn (billable)',
      await deleteHoursEntryFn({ data: { id: billable.data.id } }),
    )
  }
  if (gift.ok) {
    append(
      '9. deleteHoursEntryFn (gift)',
      await deleteHoursEntryFn({ data: { id: gift.data.id } }),
    )
  }
  if (cost.ok) {
    append(
      '9. deleteCostFn (conflict expected — billed cost, ADR-018 RESTRICT)',
      await deleteCostFn({ data: { id: cost.data.id } }),
    )
  }
  append(
    '9. deleteEngagementFn',
    await deleteEngagementFn({ data: { id: engagementId } }),
  )
  append(
    'Done — the client and its sent invoice remain (correct: sent invoices are immutable, ADR-013).',
    null,
  )
}

function RpcVerificationPage() {
  const [steps, setSteps] = useState<StepResult[]>([])
  const [running, setRunning] = useState(false)

  async function run(): Promise<void> {
    setSteps([])
    setRunning(true)
    try {
      await runSequence((name, payload) =>
        setSteps((previous) => [...previous, { name, payload }]),
      )
    } finally {
      setRunning(false)
    }
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-2xl font-bold">
        DEV ONLY — RPC contract verification
      </h1>
      <p className="mt-2 text-sm">
        Keep-forever diagnostic: runs every server function in sequence and
        renders the raw envelope of each — no styling, no interpretation.
        Creates real rows in the dev database (synthetic values only); reset
        afterwards via the README procedure for clean books. This page is not
        linked from the app navigation.
      </p>
      <button
        type="button"
        onClick={() => {
          void run()
        }}
        disabled={running}
        className="mt-4 rounded border border-neutral-600 px-4 py-2 font-medium disabled:opacity-50"
      >
        {running ? 'Running…' : 'Run full sequence'}
      </button>
      <ol className="mt-6 space-y-6">
        {steps.map((step, index) => (
          <li key={`${index}-${step.name}`}>
            <h2 className="font-semibold">{step.name}</h2>
            <pre className="mt-1 max-h-96 overflow-auto rounded bg-neutral-900 p-3 text-xs leading-relaxed text-neutral-100">
              {safeJson(step.payload)}
            </pre>
          </li>
        ))}
      </ol>
    </main>
  )
}
