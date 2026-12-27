/**
 * Effective-rate warning — ADR-017: an engagement whose effective hourly rate
 * (retainer ÷ covered hours) sits below the statutory ZZP presumption threshold
 * flags the arrangement. The threshold is rules-as-data: a yearly,
 * accountant-verified parameter (2027: €38/hr, Wet DBA), never a magic number.
 *
 * Pay-as-you-go engagements (no retainer) have no covered-hours rate to
 * evaluate here — their effective rate is the signed overflow rate itself.
 *
 * Pure per ADR-010. The below-threshold comparison is exact integer math:
 * retainerCents < thresholdCents × coveredHours — no division, no rounding.
 */

import { formatMoney, parseMoney, roundDivHalfAwayFromZero } from './money.ts'
import type { Money } from './money.ts'

/** Wet DBA ZZP presumption threshold, €/hour — 2027 value; accountant-verified yearly. */
export const ZZP_PRESUMPTION_THRESHOLD_2027 = 38

export interface EffectiveRateResult {
  /** Effective hourly rate rounded to cents for display; null when not evaluable. */
  effectiveRate: Money | null
  belowThreshold: boolean
}

export function effectiveRateWarning(
  retainer: Money | null,
  coveredHoursMo: number | null,
  threshold: number = ZZP_PRESUMPTION_THRESHOLD_2027,
): EffectiveRateResult {
  if (!Number.isInteger(threshold) || threshold < 0) {
    throw new Error(
      `invalid effective-rate threshold: ${JSON.stringify(threshold)}`,
    )
  }
  if (retainer === null || coveredHoursMo === null) {
    return { effectiveRate: null, belowThreshold: false }
  }
  if (!Number.isInteger(coveredHoursMo) || coveredHoursMo <= 0) {
    throw new Error(`invalid covered hours: ${JSON.stringify(coveredHoursMo)}`)
  }

  const retainerCents = parseMoney(retainer)
  const thresholdCents = threshold * 100
  const belowThreshold = retainerCents < thresholdCents * coveredHoursMo
  const effectiveRateCents = roundDivHalfAwayFromZero(
    BigInt(retainerCents),
    BigInt(coveredHoursMo),
  )
  return {
    effectiveRate: formatMoney(Number(effectiveRateCents)),
    belowThreshold,
  }
}
