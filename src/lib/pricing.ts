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

export interface CashChange {
  totalNio: number
  /** Rounded up to the cent, so that many dollars always cover the total. Null without a rate. */
  totalUsd: number | null
  receivedNio: number
  /** What to give back in C$; negative = what is still missing. */
  changeNio: number
  changeUsd: number | null
}

const ceil2 = (n: number) => Math.ceil(round2(n * 100)) / 100

/**
 * Change in C$ for a cash sale paid in US$, C$ or both.
 * Returns null when the exchange rate is needed but not set.
 */
export function cashChange(
  total: number,
  currency: Currency,
  received: { usd: number; nio: number },
  rate: number | null,
): CashChange | null {
  if (!rate && (currency === 'USD' || received.usd > 0)) return null
  const totalNio = currency === 'NIO' ? total : round2(total * rate!)
  const receivedNio = round2(received.nio + (received.usd > 0 ? round2(received.usd * rate!) : 0))
  const changeNio = round2(receivedNio - totalNio)
  return {
    totalNio,
    totalUsd: currency === 'USD' ? total : rate ? ceil2(total / rate) : null,
    receivedNio,
    changeNio,
    changeUsd: !rate ? null : changeNio < 0 ? -ceil2(-changeNio / rate) : round2(changeNio / rate),
  }
}

/** The "Calcular vuelto" fields: 0 when empty, null when not a number. */
export function readReceived(usdText: string, nioText: string): { typed: boolean; usd: number | null; nio: number | null } {
  return {
    typed: !!usdText.trim() || !!nioText.trim(),
    usd: usdText.trim() ? parseDecimal(usdText) : 0,
    nio: nioText.trim() ? parseDecimal(nioText) : 0,
  }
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
