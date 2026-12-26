/**
 * Money kernel — the exact-arithmetic foundation for every domain function.
 *
 * Rules (AGENTS.md money rules + ADR-002):
 *  - float is never used for amounts. Values enter as decimal strings (Drizzle
 *    `numeric` returns strings), parse once into integer cents, and all math is
 *    exact integer arithmetic. Multiplication runs through BigInt because
 *    cents × basis-points can exceed Number.MAX_SAFE_INTEGER.
 *  - one rounding mode: HALF_AWAY_FROM_ZERO (commercial rounding, symmetric for
 *    credits). It is exported and table-tested — never an implementation accident.
 *  - every value crossing this file is JSON-serializable in and out (ADR-010).
 */

export type Money = string

const MONEY_PATTERN = /^-?\d+(\.\d{1,2})?$/

/** Parse a decimal money string into integer cents. Throws on anything ambiguous. */
export function parseMoney(value: Money): number {
  if (!MONEY_PATTERN.test(value)) {
    throw new Error(`invalid money value: ${JSON.stringify(value)}`)
  }
  const negative = value.startsWith('-')
  const unsigned = negative ? value.slice(1) : value
  const [whole, fraction = ''] = unsigned.split('.')
  const cents =
    Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
  const signed = negative ? -cents : cents
  if (!Number.isSafeInteger(signed)) {
    throw new Error(`money value out of safe range: ${JSON.stringify(value)}`)
  }
  return signed
}

/** Format integer cents back into a 2-decimal money string. */
export function formatMoney(cents: number): Money {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`not a safe integer amount: ${cents}`)
  }
  const sign = cents < 0 ? '-' : ''
  const absolute = Math.abs(cents)
  const whole = Math.trunc(absolute / 100)
  const fraction = absolute % 100
  return `${sign}${whole}.${String(fraction).padStart(2, '0')}`
}

/** Sum integer cents, guarding the safe-integer range at every step. */
export function sumMoney(cents: number[]): number {
  let total = 0
  for (const value of cents) {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`not a safe integer amount: ${value}`)
    }
    total += value
    if (!Number.isSafeInteger(total)) {
      throw new Error('money sum exceeds the safe integer range')
    }
  }
  return total
}

/**
 * Divide numerator by denominator with HALF_AWAY_FROM_ZERO: exact halves round
 * away from zero (0.5 → 1, -0.5 → -1), everything else truncates toward zero.
 */
export function roundDivHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator === 0n) {
    throw new Error('division by zero')
  }
  const negative = numerator < 0n !== denominator < 0n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  const quotient = (n + d / 2n) / d
  return negative ? -quotient : quotient
}

/**
 * Apply a rate expressed in basis points (21.00% → 2100) to an amount in cents.
 * `cents × rateBp` overflows safe integers at realistic book sizes, so the
 * product runs in BigInt and the rounded result converts back.
 */
export function applyRateBp(cents: number, rateBp: number): number {
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(rateBp)) {
    throw new Error('rate application requires safe integer inputs')
  }
  const result = Number(
    roundDivHalfAwayFromZero(BigInt(cents) * BigInt(rateBp), 10000n),
  )
  if (!Number.isSafeInteger(result)) {
    throw new Error('rate application result exceeds the safe integer range')
  }
  return result
}

/**
 * Multiply two 2-decimal quantities (e.g. hours × rate) into an amount in cents.
 * `(a/100) × (b/100)` euros equals `a×b/100` cents; the product can carry a
 * half-cent remainder (1.25 × 38.50 = 48.125), resolved HALF_AWAY_FROM_ZERO.
 */
export function multiplyMoney(centsA: number, centsB: number): number {
  if (!Number.isSafeInteger(centsA) || !Number.isSafeInteger(centsB)) {
    throw new Error('multiplication requires safe integer inputs')
  }
  const result = Number(
    roundDivHalfAwayFromZero(BigInt(centsA) * BigInt(centsB), 100n),
  )
  if (!Number.isSafeInteger(result)) {
    throw new Error('multiplication result exceeds the safe integer range')
  }
  return result
}
