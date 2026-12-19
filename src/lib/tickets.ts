// Helpers for lists of sale items: items bought together, gifts, past-date sales, totals.

import { es, t, type Currency, type Material } from '../i18n/es'
import { formatMoney } from './format'

const CURRENCIES: Currency[] = ['NIO', 'USD']
const gramsFormat = new Intl.NumberFormat('es-NI', { maximumFractionDigits: 2 })

/** Groups items of the same sale, keeping the order of the list. */
export function groupTickets<T extends { ticket_id: string }>(items: T[]): T[][] {
  const map = new Map<string, T[]>()
  for (const s of items) {
    const g = map.get(s.ticket_id)
    if (g) g.push(s)
    else map.set(s.ticket_id, [s])
  }
  return [...map.values()]
}

export const isGift = (s: { amount: number }) => s.amount === 0

/** Registered later than the day it belongs to, so its time of day is unknown. */
export const isPastDate = (s: { sold_at: string; created_at: string }) =>
  new Date(s.sold_at).getTime() !== new Date(s.created_at).getTime()

/** "C$ 1,250.00", or "Regalo" for a gift. */
export function formatPrice(amount: number, currency: Currency): string {
  return amount === 0 ? es.sale.giftTag : formatMoney(amount, currency)
}

/** "Oro 14K · 3.5 g". */
export function describeMaterial(s: { material: Material; purity: string | null; grams: number | null }): string {
  return [es.material[s.material] + (s.purity ? ` ${s.purity}` : ''), s.grams != null ? `${gramsFormat.format(s.grams)} g` : '']
    .filter(Boolean)
    .join(' · ')
}

/** "Recibido US$ 50.00 · Vuelto C$ 830.00" for a cash sale where it was typed; null otherwise. */
export function cashNote(items: {
  payment_method: string
  received_usd: number | null
  received_nio: number | null
  change_nio: number | null
}[]): string | null {
  const s = items.find((x) => x.payment_method === 'cash' && x.received_usd != null)
  if (!s) return null
  const usd = Number(s.received_usd)
  const nio = Number(s.received_nio)
  const got = [usd > 0 && formatMoney(usd, 'USD'), nio > 0 && formatMoney(nio, 'NIO')].filter(Boolean).join(' + ')
  return t(es.change.note, { got, change: formatMoney(Number(s.change_nio), 'NIO') })
}

export interface CurrencyTotal {
  currency: Currency
  total: number
  /** Sales (not items) with something paid. */
  count: number
}

/** Totals per currency without voided items; currencies with nothing paid are left out. */
export function totalsOf(items: { ticket_id: string; amount: number; currency: Currency; voided: boolean }[]): CurrencyTotal[] {
  return CURRENCIES.map((currency) => {
    const paid = items.filter((s) => !s.voided && s.currency === currency && s.amount > 0)
    return { currency, total: paid.reduce((a, s) => a + s.amount, 0), count: new Set(paid.map((s) => s.ticket_id)).size }
  }).filter((x) => x.count > 0)
}

export const salesCount = (n: number) => (n === 1 ? es.dashboard.oneSale : t(es.dashboard.salesCount, { n }))
export const piecesCount = (n: number) => (n === 1 ? es.dashboard.onePiece : t(es.dashboard.piecesCount, { n }))
