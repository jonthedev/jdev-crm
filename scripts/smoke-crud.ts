/**
 * End-to-end CRUD + invoice smoke — NOT part of CI (CI has no database, by design).
 *
 * Run against the dev database (leaves the sent invoice behind — reset schemas
 * afterwards if a clean books DB is wanted):
 *   node --experimental-strip-types --env-file=.env scripts/smoke-crud.ts
 *
 * Synthetic figures only — never real arrangement numbers.
 */

import { assembleInvoice } from '../src/domain/invoice-assembly.ts'
import {
  createClient,
  createHoursEntry,
  createCost,
  deleteCost,
  deleteHoursEntry,
  deleteClient,
  getClient,
  listUnbilledReimbursableCosts,
} from '../src/db/queries/index.ts'
import {
  createEngagement,
  deleteEngagement,
} from '../src/db/queries/engagements.ts'
import {
  createDraftInvoice,
  listInvoices,
  sendInvoice,
} from '../src/db/queries/invoices.ts'

let failures = 0
function check(label: string, condition: boolean): void {
  if (condition) {
    console.log(`PASS ${label}`)
  } else {
    failures += 1
    console.error(`FAIL ${label}`)
  }
}

let giftEntry: { id: number } | null = null

async function main(): Promise<void> {
  // -- clients ---------------------------------------------------------------
  const client = await createClient({
    name: 'SMOKE BV',
    status: 'active',
    rateTier: 'relationship',
    maxDaysPerWeek: 3,
    vatId: null,
    country: 'NL',
    address: 'Smokestraat 1, Amsterdam',
    currency: 'EUR',
    notes: 'synthetic smoke client — safe to reset away',
  })
  check('client created', client.id > 0)

  // -- engagements -----------------------------------------------------------
  const engagement = await createEngagement({
    clientId: client.id,
    retainerAmount: '2500.00',
    coveredHoursMo: 10,
    overflowRate: '85.00',
    currency: 'EUR',
    startedAt: '2027-01-01',
    endedAt: null,
  })
  check('engagement created', engagement.id > 0)

  // -- hours -----------------------------------------------------------------
  const jan15 = await createHoursEntry({
    engagementId: engagement.id,
    date: '2027-01-15',
    hours: '6.00',
    kind: 'billable',
    note: null,
  })
  const jan05 = await createHoursEntry({
    engagementId: engagement.id,
    date: '2027-01-05',
    hours: '6.00',
    kind: 'billable',
    note: null,
  })
  await createHoursEntry({
    engagementId: engagement.id,
    date: '2027-01-10',
    hours: '2.00',
    kind: 'gift',
    note: 'smoke gift',
  }).then((entry) => {
    giftEntry = entry
  })

  // -- costs -----------------------------------------------------------------
  const cost = await createCost({
    date: '2027-01-12',
    description: 'SMOKE reimbursable tooling',
    category: 'tooling',
    amountExVat: '120.00',
    vat: '25.20',
    clientId: client.id,
    reimbursable: true,
    receiptRef: 'SMOKE-001',
  })
  check('cost created', cost.id > 0)

  const unbilledBefore = await listUnbilledReimbursableCosts(client.id)
  check('cost is unbilled before invoicing', unbilledBefore.length === 1)

  // -- invoice assembly + draft (same flow as createInvoiceDraftFn) ----------
  const draft = assembleInvoice({
    clientId: client.id,
    client: { country: client.country, vatId: client.vatId },
    engagement: {
      retainerAmount: engagement.retainerAmount,
      coveredHoursMo: engagement.coveredHoursMo,
      overflowRate: engagement.overflowRate,
      currency: engagement.currency,
    },
    period: { year: 2027, month: 1 },
    hoursEntries: [jan15, jan05].map((entry) => ({
      date: entry.date,
      hours: entry.hours,
      kind: entry.kind,
    })),
    reimbursableCosts: unbilledBefore,
  })
  check(
    'draft totals: ex 2790.00 / vat 585.90 / total 3375.90',
    draft.total === '3375.90',
  )

  const invoice = await createDraftInvoice(draft)
  check('draft persisted with 3 lines', invoice.lines.length === 3)
  check('draft number is null', invoice.invoiceNumber === null)

  // -- draft → sent: gapless number transaction ------------------------------
  const sent = await sendInvoice(invoice.id)
  // ADR-009: the number is minted at draft → sent with the ISSUE year (today),
  // independent of the billing period's year.
  check(
    'number assigned <issue-year>-001',
    /^\d{4}-001$/.test(sent.invoiceNumber ?? ''),
  )
  check(
    'status sent + factuurdatum set',
    sent.status === 'sent' && sent.issuedAt !== null,
  )

  const doubleSend = await sendInvoice(invoice.id).then(
    () => false,
    (error: Error) => /already sent/.test(error.message),
  )
  check('second send refused (immutable once sent)', doubleSend)

  // -- cost linkage: no double billing ---------------------------------------
  const unbilledAfter = await listUnbilledReimbursableCosts(client.id)
  check('cost no longer unbilled after invoicing', unbilledAfter.length === 0)

  const costDeleteRefused = await deleteCost(cost.id).then(
    () => false,
    () => true,
  )
  check('cost delete blocked while referenced (RESTRICT)', costDeleteRefused)

  // -- integrity: FK protects the client while its invoice exists ------------
  const clientDeleteRefused = await deleteClient(client.id).then(
    () => false,
    () => true,
  )
  check('client delete blocked by FK (RESTRICT)', clientDeleteRefused)

  // -- lists -----------------------------------------------------------------
  const invoices = await listInvoices(client.id)
  check(
    'invoice list shows client name + totals',
    invoices[0]?.clientName === 'SMOKE BV' && invoices[0]?.total === '3375.90',
  )

  const fetchedClient = await getClient(client.id)
  check('client fetch round-trips', fetchedClient.name === 'SMOKE BV')

  // -- cleanup: what the books allow (hours + engagement); the invoice is immutable --
  await deleteHoursEntry(jan15.id)
  await deleteHoursEntry(jan05.id)
  if (giftEntry !== null) {
    await deleteHoursEntry(giftEntry.id)
  }
  const engagementDeleted = await deleteEngagement(engagement.id).then(
    () => true,
    () => false,
  )
  check('engagement deleted (hours cleared first)', engagementDeleted)

  console.log(
    failures === 0
      ? '\nSMOKE: ALL CHECKS PASSED'
      : `\nSMOKE: ${failures} CHECK(S) FAILED`,
  )
  if (failures > 0) process.exitCode = 1
}

await main()
