import { es } from '../i18n/es'
import type { CashOut, EditState, Sale } from '../lib/api'
import { formatDateTime, formatMoney, formatTime } from '../lib/format'
import { isPastDate, totalsOf } from '../lib/tickets'

/** Today's totals per currency. Sales typed in today with a past date don't count for today. */
export function MyTotals({ sales }: { sales: Sale[] }) {
  const totals = totalsOf(sales.filter((s) => !isPastDate(s)))
  if (!totals.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {totals.map((x) => (
        <div key={x.currency} className="rounded-lg bg-stone-900 px-3 py-2 text-gold-200">
          <span className="text-lg font-semibold tabular-nums">{formatMoney(x.total, x.currency)}</span>
          <span className="ml-2 text-xs text-stone-400">({x.count})</span>
        </div>
      ))}
    </div>
  )
}

/** "Corrección pendiente" / "Corrección rechazada" (with the owner's note) / "Corregida". */
export function EditTag({ sale, edit }: { sale: Sale; edit: EditState | undefined }) {
  if (edit?.status === 'pending') {
    return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">⏳ {es.sale.editPending}</span>
  }
  if (edit?.status === 'rejected') {
    return (
      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
        {es.sale.editRejected}
        {edit.review_note && <span className="font-normal"> · {edit.review_note}</span>}
      </span>
    )
  }
  if (sale.edited_at) {
    return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">✓ {es.sale.edited}</span>
  }
  return null
}

/** Cash outs with their note and amount in minus. `onVoid` adds "Anular" (owner and developer). */
export function CashOutList({
  items,
  showPerson,
  showDate,
  onVoid,
}: {
  items: CashOut[]
  showPerson?: boolean
  showDate?: boolean
  onVoid?: (c: CashOut) => void
}) {
  return (
    <ul className="divide-y divide-stone-100">
      {items.map((c) => (
        <li key={c.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${c.voided ? 'text-stone-400' : ''}`}>
          <div className="min-w-0">
            <div className={`font-medium wrap-break-word ${c.voided ? 'line-through' : ''}`}>{c.note}</div>
            <div className="text-sm text-stone-500">
              {showDate ? formatDateTime(c.created_at) : formatTime(c.created_at)}
              {showPerson && ` · ${c.person?.full_name || c.person?.username || ''}`}
            </div>
            {c.voided && <div className="text-xs font-semibold tracking-wide text-red-700 uppercase">{es.cashOut.voidedTag}</div>}
          </div>
          <div className="shrink-0 text-right">
            <div className={`font-semibold tabular-nums ${c.voided ? 'line-through' : 'text-red-700'}`}>{formatMoney(-c.amount, c.currency)}</div>
            {onVoid && !c.voided && (
              <button
                type="button"
                onClick={() => onVoid(c)}
                className="mt-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                {es.dashboard.void}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
