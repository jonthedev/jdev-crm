# Known gaps — pull triggers, not TODOs

Each line leaves when its trigger fires (the strategy's pull rule: built when
pulled by pain, in priority order — never before). A line removed by a PR gets
that PR's CHANGELOG entry as its tombstone.

- **Costs edit/delete buttons** — `updateCostFn` / `deleteCostFn` exist in the
  contract (`docs/server-functions.md`); the 5e UI shipped list + create only.
  Trigger: the first real typo.
- **Engagement-close UI** — `closeEngagementFn` exists (ADR-017: close, never
  edit — a rate change is a new engagement). Trigger: an engagement actually
  ending.
- **Component library** — plain Tailwind by design (strategy slippable list).
  Trigger: consistency pain across screens. Candidate: shadcn/ui-style
  (Radix primitives + Tailwind, components copied in, no runtime lock-in).
- **TanStack Table/Form polish** — strategy slippable list. Trigger: plain
  lists and forms hurting (sorting, pagination, complex field validation).

Historical note: the day cap lived here as "built but unwired" until the
v1 close-out wired it into `createHoursEntryFn` (ADR-014, table-tested) —
removed the same day it landed.
