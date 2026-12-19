import { currencySymbol, type Currency } from '../i18n/es'

export const LOCALE = 'es-NI'
export const TIME_ZONE = 'America/Managua'

const amountFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** "C$ 1,250.00", "US$ 45.00", "-C$ 50.00". */
export function formatMoney(amount: number, currency: Currency): string {
  const sign = amount < 0 ? '-' : ''
  return `${sign}${currencySymbol[currency]} ${amountFormat.format(Math.abs(amount))}`
}

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: 'medium',
  timeZone: TIME_ZONE,
})

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TIME_ZONE,
})

const timeFormat = new Intl.DateTimeFormat(LOCALE, {
  timeStyle: 'short',
  timeZone: TIME_ZONE,
})

/** Dates are always shown in Managua time, whatever the device's time zone. */
export function formatDate(value: Date | string): string {
  return dateFormat.format(new Date(value))
}

export function formatDateTime(value: Date | string): string {
  return dateTimeFormat.format(new Date(value))
}

export function formatTime(value: Date | string): string {
  return timeFormat.format(new Date(value))
}

const time24Format = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TIME_ZONE,
})

/** "16:55": for CSV files, so spreadsheets read it as a time. */
export function formatTime24(value: Date | string): string {
  return time24Format.format(new Date(value))
}

const hourFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE })

/** Part of the day in Managua, for "Buenos días / tardes / noches". */
export function partOfDay(at: Date = new Date()): 'morning' | 'afternoon' | 'evening' {
  const hour = Number(hourFormat.format(at))
  return hour < 12 ? 'morning' : hour < 19 ? 'afternoon' : 'evening'
}
