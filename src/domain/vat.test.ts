import { describe, expect, it } from 'vitest'

import { computeTotals, deriveVatRegime, EU_COUNTRIES } from './vat'

describe('deriveVatRegime — ADR-009/016', () => {
  it.each([
    [
      'NL',
      'NL123456789B01',
      { regime: 'nl_21', flagged: false, reason: 'nl-domestic' },
    ],
    ['NL', null, { regime: 'nl_21', flagged: false, reason: 'nl-domestic' }],
    [
      'DE',
      'DE123456789',
      {
        regime: 'eu_reverse_charge',
        flagged: false,
        reason: 'eu-reverse-charge',
      },
    ],
    [
      'FR',
      'FR32123456789',
      {
        regime: 'eu_reverse_charge',
        flagged: false,
        reason: 'eu-reverse-charge',
      },
    ],
    [
      'GB',
      null,
      { regime: 'non_eu_zero', flagged: false, reason: 'non-eu-export' },
    ],
    [
      'US',
      'EIN-XX',
      { regime: 'non_eu_zero', flagged: false, reason: 'non-eu-export' },
    ],
    [
      'JP',
      null,
      { regime: 'non_eu_zero', flagged: false, reason: 'non-eu-export' },
    ],
    // Conservative default: EU without a VAT ID pays full BTW and raises the accountant flag.
    [
      'DE',
      null,
      { regime: 'nl_21', flagged: true, reason: 'eu-without-vat-id' },
    ],
    [
      'BE',
      '   ',
      { regime: 'nl_21', flagged: true, reason: 'eu-without-vat-id' },
    ],
  ])('%s + %j → %j', (country, vatId, expected) => {
    expect(deriveVatRegime(country, vatId)).toEqual(expected)
  })

  it('normalizes case and whitespace on the country code', () => {
    expect(deriveVatRegime(' nl ', null).regime).toBe('nl_21')
    expect(deriveVatRegime('de', 'DE123').regime).toBe('eu_reverse_charge')
  })

  it('rejects malformed country codes (boundary validation)', () => {
    expect(() => deriveVatRegime('D', null)).toThrow(/country/)
    expect(() => deriveVatRegime('N1L', null)).toThrow(/country/)
    expect(() => deriveVatRegime('', null)).toThrow(/country/)
  })

  it('EU set is rules-as-data with exactly the 27 members', () => {
    expect(EU_COUNTRIES.size).toBe(27)
    expect(EU_COUNTRIES.has('NL')).toBe(true)
    expect(EU_COUNTRIES.has('GB')).toBe(false) // post-Brexit: non-EU bucket
  })
})

describe('computeTotals — per-invoice BTW, HALF_AWAY_FROM_ZERO', () => {
  it.each([
    // [line amounts, vat rate, totalExVat, vat, total]
    [['2500.00'], '21.00', '2500.00', '525.00', '3025.00'],
    [['1000.00', '2500.00'], '21.00', '3500.00', '735.00', '4235.00'],
    [['0.50'], '21.00', '0.50', '0.11', '0.61'], // exact half → away from zero
    [['0.49'], '21.00', '0.49', '0.10', '0.59'],
    [['1000.00'], '9.00', '1000.00', '90.00', '1090.00'],
    [['1000.00'], '0.00', '1000.00', '0.00', '1000.00'], // reverse charge / export
    [['100.00'], '21.00', '100.00', '21.00', '121.00'], // BTW at book scale, float-free
  ])(
    '%j at %s → ex %s, vat %s, total %s',
    (amounts, vatRate, ex, vat, total) => {
      expect(
        computeTotals(
          amounts.map((amount) => ({ amount })),
          vatRate,
        ),
      ).toEqual({
        totalExVat: ex,
        vat,
        total,
      })
    },
  )

  it('keeps credit months symmetric: negative subtotal, negative VAT', () => {
    expect(computeTotals([{ amount: '-0.50' }], '21.00')).toEqual({
      totalExVat: '-0.50',
      vat: '-0.11',
      total: '-0.61',
    })
  })

  it('sums mixed positive and negative lines exactly', () => {
    expect(
      computeTotals([{ amount: '100.00' }, { amount: '-40.00' }], '21.00'),
    ).toEqual({
      totalExVat: '60.00',
      vat: '12.60',
      total: '72.60',
    })
  })

  it('rejects negative rates; empty line sets total to zeros', () => {
    expect(() => computeTotals([{ amount: '100.00' }], '-1.00')).toThrow(
      /negative/,
    )
    expect(computeTotals([], '21.00')).toEqual({
      totalExVat: '0.00',
      vat: '0.00',
      total: '0.00',
    })
  })
})
