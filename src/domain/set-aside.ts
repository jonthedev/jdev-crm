/**
 * Income set-aside — the configurable percentage (default 40) reserved for
 * taxes. An approximation, clearly labeled at every call site; never a tax
 * filing (AGENTS.md money rules). Same exact arithmetic and rounding mode as
 * the VAT path, symmetric for negative (credit-month) totals.
 *
 * Pure per ADR-010.
 */

import { applyRateBp, formatMoney, parseMoney } from './money.ts'
import type { Money } from './money.ts'

export const DEFAULT_SET_ASIDE_PCT = 40

/** Apply the set-aside percentage to a total, rounding HALF_AWAY_FROM_ZERO. */
export function setAside(
  total: Money,
  pct: number = DEFAULT_SET_ASIDE_PCT,
): Money {
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
    throw new Error(`invalid set-aside percentage: ${JSON.stringify(pct)}`)
  }
  const totalCents = parseMoney(total)
  return formatMoney(applyRateBp(totalCents, pct * 100))
}
