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

Hours added to an already-invoiced month are recorded and warned, never
billed retroactively. Review them after entry: gift-relabel the ones that
won't be billed — the honest correction, the December banked-work pattern —
and leave the rest warned.
