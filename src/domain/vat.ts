/**
 * BTW — ADR-009/016: the regime derives from the client's country (+ VAT ID
 * presence for EU B2B) and is snapshotted onto the invoice; the rate is stored
 * per invoice. VAT math is per-invoice on the line-amount subtotal, exact
 * integer arithmetic, HALF_AWAY_FROM_ZERO (money.ts), symmetric for credits.
 *
 * The EU member set and every default here are rules-as-data: they change by
 * decision, not by accident.
 *
 * Pure per ADR-010.
 */

import { applyRateBp, formatMoney, parseMoney, sumMoney } from './money.ts'
import type { Money } from './money.ts'

/** ISO 3166-1 alpha-2 codes of the EU members (rules-as-data; verify at pull time, never assume). */
export const EU_COUNTRIES: ReadonlySet<string> = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
])

export type VatRegime = 'nl_21' | 'eu_reverse_charge' | 'non_eu_zero'

export interface VatRegimeResult {
  regime: VatRegime
  /** true = the accountant question list gains an entry before this client is invoiced. */
  flagged: boolean
  reason:
    'nl-domestic' | 'eu-reverse-charge' | 'eu-without-vat-id' | 'non-eu-export'
}

/**
 * Derive the VAT regime. NL → nl_21. EU with a VAT ID → eu_reverse_charge.
 * EU WITHOUT a VAT ID → nl_21 (conservative: pay full BTW rather than assume
 * reverse-charge) and flagged — the accountant confirms before the first EU
 * invoice for that client. Everything else (UK, US, rest of world) → non_eu_zero.
 */
export function deriveVatRegime(
  country: string,
  vatId: string | null,
): VatRegimeResult {
  const normalized = country.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(normalized)) {
    throw new Error(`invalid country code: ${JSON.stringify(country)}`)
  }

  if (normalized === 'NL') {
    return { regime: 'nl_21', flagged: false, reason: 'nl-domestic' }
  }

  if (EU_COUNTRIES.has(normalized)) {
    const hasVatId = vatId !== null && vatId.trim() !== ''
    if (hasVatId) {
      return {
        regime: 'eu_reverse_charge',
        flagged: false,
        reason: 'eu-reverse-charge',
      }
    }
    return { regime: 'nl_21', flagged: true, reason: 'eu-without-vat-id' }
  }

  return { regime: 'non_eu_zero', flagged: false, reason: 'non-eu-export' }
}

export interface InvoiceLineAmount {
  amount: Money
}

export interface InvoiceTotals {
  totalExVat: Money
  vat: Money
  total: Money
}

/**
 * Per-invoice totals: subtotal of line amounts (exact, credits negative), VAT
 * applied to the subtotal once, total = subtotal + VAT (exact). VAT validity is
 * the caller's problem (ADR-013 CHECKs catch disagreement at the DB boundary).
 */
export function computeTotals(
  lines: InvoiceLineAmount[],
  vatRate: Money,
): InvoiceTotals {
  const rateCents = parseMoney(vatRate)
  if (rateCents < 0) {
    throw new Error(`vat rate cannot be negative: ${JSON.stringify(vatRate)}`)
  }
  const totalExVat = sumMoney(lines.map((line) => parseMoney(line.amount)))
  const vat = applyRateBp(totalExVat, rateCents)
  return {
    totalExVat: formatMoney(totalExVat),
    vat: formatMoney(vat),
    total: formatMoney(totalExVat + vat),
  }
}
