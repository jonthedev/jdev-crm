# Stage 5 roadmap — TanStack reading order for the CRM UI

You own this stage. This list is ordered so each document is useful for the
screen that follows it. Skim, build the screen, come back only when stuck —
the contracts are in `docs/server-functions.md`.

Docs roots: <https://tanstack.com/start> · <https://tanstack.com/router> ·
<https://tanstack.com/query> — use the "latest" docs for React.

## 0. Orientation (~1 hour)

1. **TanStack Start — overview + project structure**: how SSR + server
   functions relate; where `src/routes` and `src/functions` sit. You already
   have a scaffolded app — read to navigate, not to create.
2. **TanStack Router — file-based routing**: the `src/routes` directory IS the
   route tree. `__root.tsx` is your layout shell; `index.tsx` is `/`.

## 1. Clients screen (list + create/edit form)

3. **Router — data loading with `route.options.loader`** + **TanStack Query —
   useQuery**: the pattern is loader calls `listClientsFn` (server functions
   are callable from loaders and components).
4. **Query — mutations (`useMutation`) + invalidation
   (`queryClient.invalidateQueries`)**: wire `createClientFn` /
   `updateClientFn` to a plain form; invalidate `['clients']` on success.
   Plain controlled form first — TanStack Form is a later pull (strategy:
   plain forms are fine for v1).
5. **Query — the error envelope**: `result.ok === false` → branch on
   `error.code`; show `issues` for validation, `message` for domain errors.
   The contract doc lists every code per function.

## 2. Hours tracker (engagement picker + month grid + entry form)

6. **Router — params & validated searches** (`Route.useParams`) for
   `/engagements/$id/hours`-style paths.
7. **Query — query keys**: `['hours', engagementId, 'YYYY-MM']` — changing the
   month changes the key; no manual refetching.

## 3. Invoice views (draft creation + list + print-ready detail)

8. **Query — mutations** again: `createInvoiceDraftFn` (client + engagement +
   period → the server assembles), then `sendInvoiceFn` (confirm dialog →
   number appears). Invalidate `['invoices']` after each.
9. **Rendering the printable invoice**: server-rendered markup + browser
   print-to-PDF (ADR-008) — plain semantic HTML, a `@media print` stylesheet,
   zero PDF libraries.

## 4. When tables get real (optional pull)

10. **TanStack Table** — column defs + sorting/pagination for the clients and
    invoices lists. Pull only when plain lists hurt (strategy slippable list).

## Ground rules while building

- Data ONLY via `src/functions` (never import `src/db`) — see
  `docs/server-functions.md`.
- Totals come from return shapes; components never compute money.
- TanStack primitives first; one-off styling is tech debt (AGENTS.md).
- Branch on `error.code`; never parse error strings.
