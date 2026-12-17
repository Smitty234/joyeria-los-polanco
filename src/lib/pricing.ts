import type { Currency } from '../i18n/es'

/** Quick adjustments offered on gold/silver sales, in % of the suggested price. */
export const PRICE_ADJUST_PERCENTS = [-20, -15, -10, -5, 5, 10, 15, 20] as const

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/**
 * Suggested price for a gold/silver sale, in the sale currency.
 * Mirrors record_sale in the database: round(grams × C$/g, 2), then ÷ rate for US$.
 * Returns null when the price per gram (or, for US$, the exchange rate) is not set.
 */
export function suggestedAmount(
  grams: number,
  pricePerGramNio: number | null,
  currency: Currency,
  exchangeRate: number | null,
): number | null {
  if (!(grams > 0) || pricePerGramNio == null) return null
  const nio = round2(grams * pricePerGramNio)
  if (currency === 'NIO') return nio
  return exchangeRate ? round2(nio / exchangeRate) : null
}

export function applyPercent(base: number, percent: number): number {
  return round2(base * (1 + percent / 100))
}

/**
 * Parses what staff type into a number field. Prices: "9,000.50" (comma = thousands).
 * Grams: "3,5" is also read as 3.5, since a weight never has a thousands separator.
 */
export function parseDecimal(text: string, commaIsDecimal = false): number | null {
  let s = text.trim().replace(/\s/g, '')
  if (!s) return null
  s = commaIsDecimal && !s.includes('.') ? s.replace(',', '.') : s.replace(/,/g, '')
  if (!/^\d*\.?\d*$/.test(s) || s === '.') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
