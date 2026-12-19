// Date ranges in Managua time (UTC−6 all year, no daylight saving). Weeks start on Monday.
// A "local" Date here is the instant shifted by −6 h, read with getUTC* methods.

import { es, t } from '../i18n/es'
import { LOCALE, TIME_ZONE } from './format'

export type PeriodKind = 'day' | 'week' | 'month' | 'year'
export const PERIOD_KINDS: PeriodKind[] = ['day', 'week', 'month', 'year']

const OFFSET_MS = 6 * 60 * 60 * 1000

function parts(date: Date) {
  const l = new Date(date.getTime() - OFFSET_MS)
  return { y: l.getUTCFullYear(), m: l.getUTCMonth(), d: l.getUTCDate(), dow: (l.getUTCDay() + 6) % 7 }
}

/** Midnight in Managua of the given calendar date (month/day may overflow; Date.UTC normalizes). */
function managuaMidnight(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d) + OFFSET_MS)
}

/** [from, to) of the period of `kind` that contains `anchor`. */
export function periodRange(kind: PeriodKind, anchor: Date = new Date()): { from: Date; to: Date } {
  const { y, m, d, dow } = parts(anchor)
  switch (kind) {
    case 'day':
      return { from: managuaMidnight(y, m, d), to: managuaMidnight(y, m, d + 1) }
    case 'week':
      return { from: managuaMidnight(y, m, d - dow), to: managuaMidnight(y, m, d - dow + 7) }
    case 'month':
      return { from: managuaMidnight(y, m, 1), to: managuaMidnight(y, m + 1, 1) }
    case 'year':
      return { from: managuaMidnight(y, 0, 1), to: managuaMidnight(y + 1, 0, 1) }
  }
}

export function managuaDayRange(date: Date = new Date()) {
  return periodRange('day', date)
}

/** An anchor inside the previous (dir = −1) or next (dir = 1) period. Noon avoids edge cases. */
export function shiftPeriod(kind: PeriodKind, anchor: Date, dir: -1 | 1): Date {
  const { y, m, d } = parts(anchor)
  const noon = (yy: number, mm: number, dd: number) => new Date(managuaMidnight(yy, mm, dd).getTime() + 12 * 3600 * 1000)
  switch (kind) {
    case 'day':
      return noon(y, m, d + dir)
    case 'week':
      return noon(y, m, d + 7 * dir)
    case 'month':
      return noon(y, m + dir, 1)
    case 'year':
      return noon(y + dir, 0, 1)
  }
}

export function isCurrentPeriod(kind: PeriodKind, anchor: Date, now: Date = new Date()): boolean {
  return periodRange(kind, anchor).from.getTime() === periodRange(kind, now).from.getTime()
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, ...opts })
const fullDate = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const dayMonth = fmt({ day: 'numeric', month: 'short' })
const dayMonthYear = fmt({ day: 'numeric', month: 'short', year: 'numeric' })
const monthYear = fmt({ month: 'long', year: 'numeric' })

export function periodLabel(kind: PeriodKind, anchor: Date): string {
  const { from, to } = periodRange(kind, anchor)
  switch (kind) {
    case 'day':
      return fullDate.format(from)
    case 'week': {
      const last = new Date(to.getTime() - 1)
      return t(es.dashboard.weekOf, { from: dayMonth.format(from), to: dayMonthYear.format(last) })
    }
    case 'month':
      return monthYear.format(from)
    case 'year':
      return String(parts(anchor).y)
  }
}

/** First day a sale can be registered for (mirrors sale_moment in the database). */
export const FIRST_SALE_DAY = '2020-01-01'

/** "lunes, 14 de diciembre de 2026". */
export function formatLongDay(date: Date): string {
  return fullDate.format(date)
}

/** "YYYY-MM-DD" of the Managua date, for <input type="date">. */
export function toDateInput(date: Date): string {
  return new Date(date.getTime() - OFFSET_MS).toISOString().slice(0, 10)
}

export function fromDateInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  return new Date(managuaMidnight(+m[1], +m[2] - 1, +m[3]).getTime() + 12 * 3600 * 1000)
}
