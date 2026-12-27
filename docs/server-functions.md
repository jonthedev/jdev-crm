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

| Function             | Method | Validator                | Returns            | Wraps              |
| -------------------- | ------ | ------------------------ | ------------------ | ------------------ |
| `listHoursFn`        | GET    | `hoursListSchema`        | rows, date-ordered | `listHours`        |
| `createHoursEntryFn` | POST   | `hoursEntryCreateSchema` | created row        | `createHoursEntry` |
| `deleteHoursEntryFn` | POST   | `idOnlyDeleteSchema`     | deleted `{ id }`   | `deleteHoursEntry` |

```ts

```

const hoursEntryCreateSchema = z.object({
engagementId: z.number().int(),
date: isoDateSchema,
hours: moneySchema, // DB CHECK: must be > 0
kind: z.enum(['billable', 'gift']), // intent only — ADR-012
note: z.string().nullish(),
})
const hoursListSchema = z.object({
engagementId: z.number().int(),
year: z.number().int(),
month: z.number().int().min(1).max(12),
})

````

Correction convention (v1, intentional): entries are fixed by delete +
re-create — no update function. An update lands when editing hurts (pull rule);
confirmed at the Stage 4 review.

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
````

Error cases: `conflict` on delete of a cost already on an invoice line
(partial unique index — no double billing, ADR-007).

## Entity: invoices (`src/functions/invoices.ts`)

| Function               | Method | Validator                  | Returns                              | Wraps                                    |
| ---------------------- | ------ | -------------------------- | ------------------------------------ | ---------------------------------------- |
| `createInvoiceDraftFn` | POST   | `invoiceDraftCreateSchema` | draft + lines                        | `assembleInvoice` → `createDraftInvoice` |
| `listInvoicesFn`       | GET    | `clientIdQuerySchema`      | rows + `clientName`                  | `listInvoices`                           |
| `getInvoiceFn`         | GET    | `invoiceSendSchema`        | invoice + lines                      | `getInvoice`                             |
| `sendInvoiceFn`        | POST   | `invoiceSendSchema`        | sent row (number, status, issued_at) | `sendInvoice`                            |

```ts
const invoiceDraftCreateSchema = z.object({
  clientId: z.number().int(),
  engagementId: z.number().int(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
})
const invoiceSendSchema = z.object({ invoiceId: z.number().int() })
```

Behavior notes:

- The draft is assembled SERVER-SIDE from the books (hours, rates, costs are
  loaded from the DB, never accepted from the client). Classification
  (covered/overflow split), the regime + rate snapshot, and totals all come
  from tested domain functions.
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

## Query conventions (TanStack Query wiring)

Cache keys — hierarchical, stable, one pattern:

```
['clients']                       → listClientsFn
['client', id]                    → getClientFn
['engagements', clientId]         → listEngagementsFn
['hours', engagementId, YYYY-MM]  → listHoursFn
['costs'] / ['costs', clientId]   → listCostsFn
['invoices'] / ['invoices', clientId] → listInvoicesFn
['invoice', id]                   → getInvoiceFn
```

Mutation → invalidation map (after a successful mutation, invalidate exactly):

| Mutation                        | Invalidates                                                         |
| ------------------------------- | ------------------------------------------------------------------- |
| create/update/delete client     | `['clients']`, `['client', id]`                                     |
| create/close/delete engagement  | `['engagements', clientId]`, `['invoices']` (totals react to terms) |
| create/delete hours entry       | `['hours', engagementId, YYYY-MM]`, `['invoices']`                  |
| create/update/delete cost       | `['costs']`, `['invoices']`                                         |
| createInvoiceDraft, sendInvoice | `['invoices']`, `['invoice', id]`                                   |

## Totals

Every total the UI displays — `totalExVat`, `vat`, `total`, set-aside amounts —
arrives inside a server-function return shape. The UI renders totals; it never
computes them (AGENTS.md). If a screen needs a total that no function returns,
add it to the function — not to the component.
