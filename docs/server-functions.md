# Server functions — the API contract for the UI

## The boundary rule (read this first)

**The UI never imports `src/db` or anything from it.** Routes and components
reach data ONLY through the server functions in `src/functions/*.ts` — they are
the single seam between the React tree and the books. If you find yourself
typing `from '../db/` inside a component, stop: that's the one mistake a
stack-learner is most likely to make, and it bypasses validation, the error
taxonomy, and the domain rules in one move.

Every server function returns the same envelope:

```ts
{ ok: true, data: T }
{ ok: false, error: { code, message, issues?, details? } }
```

Branch on `error.code` — never parse `error.message`. The codes:
`validation` (zod failed — `issues` carries per-field messages), `domain` (a
business rule refused it — show `message` to the user), `not_found`,
`conflict` (unique/FK violation), `internal` (log it, show a generic message).
Validation runs inside each handler against that function's schema below
(envelope-preserving — failures return the error envelope, they do not
throw); TanStack's `.validator` is a passthrough (`passInput`).

## Entity: clients (`src/functions/clients.ts`)

| Function         | Method | Validator            | Returns                            | Wraps                          |
| ---------------- | ------ | -------------------- | ---------------------------------- | ------------------------------ |
| `listClientsFn`  | GET    | none                 | `clients rows[]` (ordered by name) | `queries/clients.listClients`  |
| `getClientFn`    | GET    | `idSchema`           | one row                            | `queries/clients.getClient`    |
| `createClientFn` | POST   | `clientCreateSchema` | created row                        | `queries/clients.createClient` |
| `updateClientFn` | POST   | `clientUpdateSchema` | updated row                        | `queries/clients.updateClient` |
| `deleteClientFn` | POST   | `idSchema`           | deleted `{ id }`                   | `queries/clients.deleteClient` |

```ts
const clientCreateSchema = z.object({
  name: z.string().min(1),
  status: z.enum(['active', 'inactive', 'prospect']),
  rateTier: z.enum(['relationship', 'market']),
  maxDaysPerWeek: z.number().int().min(1).max(7),
  vatId: z.string().min(1).nullish(),
  country: z.string().length(2), // ISO 3166-1 alpha-2 — uppercased server-side
  address: z.string().min(1), // print requirement
  currency: z.string().length(3),
  notes: z.string().nullish(),
})
// clientUpdateSchema = clientCreateSchema.partial() + { id }
```

Error cases: `validation` (schema), `conflict` on delete when the client has
engagements/invoices/costs (FK RESTRICT — ADR-013 books integrity).

## Entity: engagements (`src/functions/engagements.ts`)

| Function               | Method | Validator                | Returns                 | Wraps                |
| ---------------------- | ------ | ------------------------ | ----------------------- | -------------------- |
| `listEngagementsFn`    | GET    | `idSchema` (`clientId`)  | rows, newest first      | `listEngagements`    |
| `listAllEngagementsFn` | GET    | none                     | rows, grouped by client | `listAllEngagements` |
| `getEngagementFn`      | GET    | `idSchema`               | one row                 | `getEngagement`      |
| `createEngagementFn`   | POST   | `engagementCreateSchema` | created row             | `createEngagement`   |
| `closeEngagementFn`    | POST   | `engagementUpdateSchema` | updated row             | `closeEngagement`    |
| `deleteEngagementFn`   | POST   | `idSchema`               | deleted `{ id }`        | `deleteEngagement`   |

```ts
const engagementCreateSchema = z.object({
  clientId: z.number().int(),
  retainerAmount: moneySchema.nullish(), // NULL = pay-as-you-go
  coveredHoursMo: z.number().int().min(1).nullish(),
  overflowRate: moneySchema, // single rate — ADR-017
  currency: z.string().length(3),
  startedAt: isoDateSchema,
  endedAt: isoDateSchema.nullish(),
})
// engagementUpdateSchema = { id, endedAt?, active? } — TERMS ARE IMMUTABLE
// (ADR-017): a rate change is a NEW engagement, not an edit.
```

Error cases: `validation`; `conflict` on delete when hours entries exist.

## Entity: hours (`src/functions/hours.ts`)

| Function             | Method | Validator                | Returns                         | Wraps              |
| -------------------- | ------ | ------------------------ | ------------------------------- | ------------------ |
| `listHoursFn`        | GET    | `hoursListSchema`        | rows + `warnings`, date-ordered | `listHours`        |
| `createHoursEntryFn` | POST   | `hoursEntryCreateSchema` | created row                     | `createHoursEntry` |
| `deleteHoursEntryFn` | POST   | `idOnlyDeleteSchema`     | deleted `{ id }`                | `deleteHoursEntry` |

```ts
const hoursEntryCreateSchema = z.object({
  engagementId: z.number().int(),
  date: isoDateSchema,
  // boundary rule + DB CHECKs (hours_entries_positive,
  // hours_entries_hours_max): must be > 0 and ≤ 24 — one entry is one
  // calendar day; a week is logged as per-day entries
  hours: moneySchema
    .refine((value) => Number(value) > 0, 'hours must be positive')
    .refine(
      (value) => Number(value) <= 24,
      'hours must be at most 24 in a day',
    ),
  kind: z.enum(['billable', 'gift']), // intent only — ADR-012
  note: z.string().nullish(),
})
const hoursListSchema = z.object({
  engagementId: z.number().int(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
})
```

Correction convention (v1, intentional): entries are fixed by delete +
re-create — no update function. An update lands when editing hurts (pull rule);
confirmed at the Stage 4 review.

Error cases: `domain` when the entry date falls outside the engagement term
(`assertHoursWithinTerm`, ADR-017) — "hours date … precedes/follows …";
`domain` when the entry breaches the client's day cap (ADR-014, wired at
entry: the Mon–Sun week's worked days across all the client's engagements,
gifts included, vs `clients.max_days_per_week`) — "day cap exceeded: …";
`domain` when the period is frozen by a DRAFT covering the entry's client +
month (ADR-013) — "delete the draft first, then correct the hours and
re-assemble"; sent/paid periods freeze deletions only ("corrections are
credit invoices", ADR-009) — additions are recorded and warned at read;
`not_found` when the engagement does not exist.

`listHoursFn` returns `entries` plus `warnings` — the period's state
surfaced at read, persistent on the tracker:

- covered pool exceeded: the month's billable hours exceed
  `coveredHoursMo` — it reports the overflow hours and the signed overflow
  rate (computed by `classifyHours`; pay-as-you-go engagements skip it).
- day-cap weeks at or over the cap: Mon–Sun weeks overlapping the month
  (adjacent months fetched so straddling weeks evaluate complete) —
  "week of YYYY-MM-DD: N client-days equals/exceeds the cap".
- the month is covered by a sent/paid invoice: hours recorded there
  appear on no invoice (corrections are credit invoices, ADR-009).

All warnings are computed server-side (exact cents via `parseMoney`, caps
via `checkDayCap`) — the UI renders them, never computes.

## Entity: costs (`src/functions/costs.ts`)

| Function                          | Method | Validator               | Returns                | Wraps                           |
| --------------------------------- | ------ | ----------------------- | ---------------------- | ------------------------------- |
| `listCostsFn`                     | GET    | `clientIdQuerySchema`   | rows, date-ordered     | `listCosts`                     |
| `listUnbilledReimbursableCostsFn` | GET    | `idSchema` (`clientId`) | `{ costId, amount }[]` | `listUnbilledReimbursableCosts` |
| `createCostFn`                    | POST   | `costCreateSchema`      | created row            | `createCost`                    |
| `updateCostFn`                    | POST   | `costUpdateSchema`      | updated row            | `updateCost`                    |
| `deleteCostFn`                    | POST   | `idSchema`              | deleted `{ id }`       | `deleteCost`                    |

```ts
const costCreateSchema = z.object({
  date: isoDateSchema,
  description: z.string().min(1),
  category: z.enum([
    'tooling',
    'hosting',
    'hardware/homelab',
    'education',
    'other',
  ]),
  amountExVat: moneySchema,
  vat: moneySchema,
  clientId: z.number().int().nullish(), // NULL = business expense, not reimbursable
  reimbursable: z.boolean(),
  receiptRef: z.string().nullish(),
})
```

Error cases: `domain` on update or delete of a cost already on an invoice
line — billed costs are immutable (ADR-007/018): the invoice's snapshot and
the ledger must never diverge, so corrections are a credit invoice + a new
cost record. Unbilled costs update and delete freely.

## Entity: invoices (`src/functions/invoices.ts`)

| Function                 | Method | Validator                  | Returns                                                   | Wraps                                    |
| ------------------------ | ------ | -------------------------- | --------------------------------------------------------- | ---------------------------------------- |
| `createInvoiceDraftFn`   | POST   | `invoiceDraftCreateSchema` | draft + lines + earnings                                  | `assembleInvoice` → `createDraftInvoice` |
| `listInvoicesFn`         | GET    | `clientIdQuerySchema`      | rows + `clientName`                                       | `listInvoices`                           |
| `getInvoiceFn`           | GET    | `invoiceSendSchema`        | invoice + lines + earnings                                | `getInvoice`                             |
| `sendInvoiceFn`          | POST   | `invoiceSendSchema`        | sent row (number, status, issued_at)                      | `sendInvoice`                            |
| `recordInvoiceSentFn`    | POST   | `invoiceRecordSentSchema`  | sent row (Wise number, issued_at)                         | `recordInvoiceSent`                      |
| `markInvoicePaidFn`      | POST   | `markInvoicePaidSchema`    | paid row (paid_at)                                        | `markInvoicePaid`                        |
| `deleteInvoiceDraftFn`   | POST   | `invoiceSendSchema`        | deleted `{ id }`                                          | `deleteInvoiceDraft`                     |
| `listDraftablePeriodsFn` | GET    | none                       | per engagement: months with billable hours + drafted flag | `listDraftablePeriods`                   |

```ts
const invoiceDraftCreateSchema = z.object({
  clientId: z.number().int(),
  engagementId: z.number().int(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
})
const invoiceSendSchema = z.object({ invoiceId: z.number().int() })
const invoiceRecordSentSchema = z.object({
  invoiceId: z.number().int(),
  invoiceNumber: z.string().min(1),
  issuedAt: isoDateSchema,
})
const markInvoicePaidSchema = z.object({
  invoiceId: z.number().int(),
  paidAt: isoDateSchema,
})
```

Behavior notes:

- The draft is assembled SERVER-SIDE from the books (hours, rates, costs are
  loaded from the DB, never accepted from the client). Classification
  (covered/overflow split), the regime + rate snapshot, and totals all come
  from tested domain functions.
- **Lane B (ADR-019):** the number of record is Wise's — the UI's "send"
  step is `recordInvoiceSentFn` (Wise number + date, draft → sent);
  `sendInvoiceFn` (CRM-minted, gapless) stays available and tested but is
  not the operational path. Status flow: draft → sent → paid, with
  `markInvoicePaidFn` recording `paidAt` when the money lands.
- Re-recording a sent invoice returns `domain` ("invoice N is already sent");
  a duplicate Wise number returns `conflict` (unique index); marking paid
  before sent returns `domain`. Assembling an empty period (no retainer, no
  billable hours, no unbilled costs) returns `domain` with the real message
  — "nothing to invoice for YYYY-MM: …" — via `NothingToInvoiceError`.
- `getInvoiceFn` enriches the shape for the earnings view: `setAsidePct`,
  `setAside`, `netAfterSetAside` (the approximation on revenue ex VAT,
  computed by the tested `setAside`) — the UI renders these, never computes.
  Reimbursable lines carry `costDescription` (read-side join) for the Wise
  worksheet.
- `listDraftablePeriodsFn` (key `['invoices', 'draftable']`) is the
  "what's unbilled" read: per engagement, the months holding billable
  hours (server-computed sums, gifts excluded) and whether that client +
  period already carries an invoice (ADR-013 one-per-period). Every
  `['invoices']` prefix invalidation refreshes it — hours, engagement, and
  invoice mutations all do.
- **The period freeze (flow discipline):** a draft freezes its client +
  month — hours cannot be added or removed while it exists, so a draft can
  never diverge from the books; sent/paid periods stay frozen permanently
  (corrections are credit invoices, ADR-009). Both create and delete hours
  return `domain` with the reason and the escape (delete the draft,
  correct, re-assemble). `deleteInvoiceDraftFn` deletes drafts only —
  sent/paid refuse ("sent invoices are permanent"); deleting cascades the
  draft's lines and releases the freeze.
- `sendInvoiceFn` mints the number transactionally: advisory lock on the issue
  year → `nextInvoiceSequence` (throws on gaps/corruption) → status flip with a
  re-check. Gapless, unique, `YYYY-NNN` (ADR-009). Sent invoices are immutable
  (trigger + domain); corrections are credit invoices — not buildable via these
  functions yet (backlog).
- Credit lines carry `cost_id` NULL — the original line holds the link; a
  credit references the invoice, not the cost (ADR-018).
- A reversed-then-rebilled cost is a NEW cost record, never line reuse
  (ADR-018).
- Error cases: `not_found`, `domain` ("already sent", "nothing to invoice",
  "engagement does not belong to this client"), `conflict` (unique).

## Vat-aangifte prep (`src/functions/vat-aangifte.ts`)

| Function                 | Method | Validator               | Returns                                       | Wraps                                 |
| ------------------------ | ------ | ----------------------- | --------------------------------------------- | ------------------------------------- |
| `getQuarterVatSummaryFn` | GET    | `vatSummaryQuerySchema` | figures + source buckets + warnings (ADR-022) | `quarterVatSummary` (domain, ADR-022) |

```ts
const vatSummaryQuerySchema = z.object({
  year: z.number().int(),
  quarter: z.number().int().min(1).max(4),
})
```

Read-only prep for the quarterly btw-aangifte: the six portal figures (1a
base/VAT, 4a base/VAT, 5b entered; 5a/5e the portal's auto-totals from the
ROUNDED values), each figure's source bucket (`invoices1a`, `costs4a`,
`costs5b`), the exact pre-rounding derivation, and three warning lists —
foreign-regime invoices (sections 3a/3b stay manual, per the runbook), the
zero-VAT verify bucket, straddling invoices. All math lives in
`src/domain/vat-aangifte.ts` (ADR-022, table-driven tested, money-reviewed);
this boundary fetches only the quarter's rows via `quarterDateRange` and
delegates. The filing itself stays human (DigiD → Mijn Belastingdienst).

Error cases: `validation` (schema). A broken-books row (e.g. a sent invoice
without totals) is refused loudly by the domain and surfaces as `internal`
with the real reason logged — never a silently shorted filing figure.

## Query conventions (TanStack Query wiring)

Cache keys — hierarchical, stable, one pattern:

```
['clients']                       → listClientsFn
['client', id]                    → getClientFn
['engagements', clientId]         → listEngagementsFn
['hours', engagementId, YYYY-MM]  → listHoursFn
['costs'] / ['costs', clientId]   → listCostsFn
['invoices'] / ['invoices', clientId] → listInvoicesFn
['invoices', 'draftable']     → listDraftablePeriodsFn
['invoice', id]                   → getInvoiceFn
['vat-summary', year, quarter]    → getQuarterVatSummaryFn
```

Mutation → invalidation map (after a successful mutation, invalidate exactly):

| Mutation                                                                                | Invalidates                                                         |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| create/update/delete client                                                             | `['clients']`, `['client', id]`                                     |
| create/close/delete engagement                                                          | `['engagements', clientId]`, `['invoices']` (totals react to terms) |
| create/delete hours entry                                                               | `['hours', engagementId, YYYY-MM]`, `['invoices']`                  |
| create/update/delete cost                                                               | `['costs']`, `['invoices']`, `['vat-summary']`                      |
| createInvoiceDraft, recordInvoiceSent, markInvoicePaid, deleteInvoiceDraft, sendInvoice | `['invoices']`, `['invoice', id]`                                   |

Read-only note: the three invoice mutations that change status
(`recordInvoiceSent`, `markInvoicePaid`, `sendInvoice`) ALSO invalidate
`['vat-summary']` — a quarter's figures shift when an invoice is recorded
sent or paid. Draft create/delete never touches it: drafts don't figure in
the aangifte until recorded sent.

## Totals

Every total the UI displays — `totalExVat`, `vat`, `total`, set-aside amounts —
arrives inside a server-function return shape. The UI renders totals; it never
computes them (AGENTS.md). If a screen needs a total that no function returns,
add it to the function — not to the component.

## Usage patterns — TanStack Query wiring + captured envelopes

Everything below was executed by `/dev/rpc` against the real dev database —
the envelopes are captured ground truth, not illustrations. Inputs are typed
by the zod schemas exported from `src/functions/schemas.ts`
(`z.infer<typeof clientCreateSchema>`), and every mutation invalidates per
the map above.

### Clients

```tsx
// read — the list (cache key: ['clients'])
const clientsQuery = useQuery({ queryKey: ['clients'], queryFn: listClientsFn })
// clientsQuery.data → Result<ClientRow[]> — branch on .ok

// write — create, then invalidate exactly per the map
const qc = useQueryClient()
const createClient = useMutation({
  mutationFn: (input: z.infer<typeof clientCreateSchema>) =>
    createClientFn({ data: input }),
  onSuccess: (result) => {
    if (result.ok) {
      qc.invalidateQueries({ queryKey: ['clients'] })
      qc.invalidateQueries({ queryKey: ['client', result.data.id] })
    } else if (result.error.code === 'validation') {
      // render result.error.issues per field
    }
  },
})
createClient.mutate({
  name: 'Acme BV',
  status: 'prospect',
  rateTier: 'market',
  maxDaysPerWeek: 2,
  vatId: null,
  country: 'NL',
  address: '…',
  currency: 'EUR',
})
```

Captured success envelope:

```json
{
  "ok": true,
  "data": {
    "id": 1,
    "name": "RPC Smoke 094924",
    "status": "active",
    "rateTier": "relationship",
    "maxDaysPerWeek": 3,
    "vatId": null,
    "country": "NL",
    "address": "RPC Smokestraat 1, Amsterdam",
    "currency": "EUR",
    "notes": "rpc smoke — updated"
  }
}
```

Deleting a client that engagements or invoices reference returns `conflict`
(FK RESTRICT) — expected shape per the taxonomy:

```json
{
  "ok": false,
  "error": {
    "code": "conflict",
    "message": "that record is referenced by other records"
  }
}
```

### Engagements

```tsx
// read — one client's engagements (cache key: ['engagements', clientId])
const q = useQuery({
  queryKey: ['engagements', clientId],
  queryFn: () => listEngagementsFn({ data: { id: clientId } }),
})

// terms are immutable (ADR-017): close, never edit — a rate change is a NEW engagement
const close = useMutation({
  mutationFn: (input: {
    id: number
    endedAt?: string | null
    active?: boolean
  }) => closeEngagementFn({ data: input }),
  onSuccess: (result) => {
    if (result.ok) {
      qc.invalidateQueries({ queryKey: ['engagements', result.data.clientId] })
    }
  },
})
```

Captured envelope:

```json
{
  "ok": true,
  "data": {
    "id": 1,
    "clientId": 1,
    "retainerAmount": "2500.00",
    "coveredHoursMo": 10,
    "overflowRate": "85.00",
    "currency": "EUR",
    "active": true,
    "startedAt": "2026-12-30",
    "endedAt": null
  }
}
```

### Hours

```tsx
// read — one engagement's month (cache key includes the period)
const hoursQuery = useQuery({
  queryKey: ['hours', engagementId, '2027-01'],
  queryFn: () => listHoursFn({ data: { engagementId, year: 2027, month: 1 } }),
})

// create — intent only: 'billable' | 'gift' (ADR-012)
const createEntry = useMutation({
  mutationFn: (input: z.infer<typeof hoursEntryCreateSchema>) =>
    createHoursEntryFn({ data: input }),
  onSuccess: () => qc.invalidateQueries({ queryKey: ['hours', engagementId] }),
})
```

Captured list — the 12h billable entry against a 10h pool classified as 10
covered + 2 overflow on the draft; the gift was logged, never billed:

```json
[
  {
    "id": 1,
    "date": "2026-12-30",
    "hours": "12.00",
    "kind": "billable",
    "note": null
  },
  {
    "id": 2,
    "date": "2026-12-30",
    "hours": "2.00",
    "kind": "gift",
    "note": "rpc gift"
  }
]
```

Captured validation failure — negative hours:

```json
{
  "ok": false,
  "error": {
    "code": "validation",
    "message": "validation failed",
    "issues": [{ "path": "hours", "message": "hours must be positive" }]
  }
}
```

### Costs

```tsx
// read — unbilled reimbursable costs feed draft assembly (ADR-007)
const unbilled = useQuery({
  queryKey: ['costs', 'unbilled', clientId],
  queryFn: () => listUnbilledReimbursableCostsFn({ data: { id: clientId } }),
})
// → { ok: true, data: [{ costId: 1, amount: '120.00' }] }
```

Deleting a cost already on an invoice line returns `conflict` (ADR-018
RESTRICT — one line per cost, ever).

### Invoices

```tsx
// assemble a draft — the server loads hours/rates/costs and computes everything
const createDraft = useMutation({
  mutationFn: (input: z.infer<typeof invoiceDraftCreateSchema>) =>
    createInvoiceDraftFn({ data: input }),
  onSuccess: () => qc.invalidateQueries({ queryKey: ['invoices'] }),
})

// send — number minted transactionally (ADR-009); immutable once sent
const send = useMutation({
  mutationFn: (input: z.infer<typeof invoiceSendSchema>) =>
    sendInvoiceFn({ data: input }),
  onSuccess: () => {
    qc.invalidateQueries({ queryKey: ['invoices'] })
    qc.invalidateQueries({ queryKey: ['invoice', input.invoiceId] })
  },
})
```

Captured draft — regime + rate snapshotted, number NULL, totals computed:

```json
{
  "ok": true,
  "data": {
    "id": 1,
    "billingPeriod": "2026-12-01",
    "invoiceNumber": null,
    "status": "draft",
    "vatRegime": "nl_21",
    "vatRate": "21.00",
    "totalExVat": "2790.00",
    "vat": "585.90",
    "total": "3375.90",
    "lines": [
      {
        "kind": "retainer",
        "hours": null,
        "rate": null,
        "amount": "2500.00",
        "costId": null
      },
      {
        "kind": "overflow",
        "hours": "2.00",
        "rate": "85.00",
        "amount": "170.00",
        "costId": null
      },
      {
        "kind": "reimbursable_cost",
        "hours": null,
        "rate": null,
        "amount": "120.00",
        "costId": 1
      }
    ]
  }
}
```

Captured — send mints the number, and the double-send refusal:

```json
{ "ok": true, "data": { "invoiceNumber": "2026-001", "status": "sent", "issuedAt": "2026-12-30", … } }
{ "ok": false, "error": { "code": "domain", "message": "invoice 1 is already sent" } }
```

Render `totalExVat` / `vat` / `total` from these envelopes — never compute in
the component.
