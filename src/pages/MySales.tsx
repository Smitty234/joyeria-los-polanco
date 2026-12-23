import { useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { EditSaleDialog } from '../components/EditSaleDialog'
import { CashOutList, EditTag, MyTotals } from '../components/MySalesParts'
import { Toast } from '../components/Toast'
import { useMySales } from '../components/useMySales'
import { useToast } from '../components/useToast'
import { es, t } from '../i18n/es'
import type { EditState, Sale } from '../lib/api'
import { formatDate, formatMoney, formatTime } from '../lib/format'
import { cashNote, formatPrice, groupTickets, isGift, isPastDate, totalsOf } from '../lib/tickets'
import { isManager } from '../lib/types'

const gramsFormat = new Intl.NumberFormat('es-NI', { maximumFractionDigits: 2 })

/** "Mis ventas": everything the person registered today, with every detail of each sale. */
export default function MySales() {
  const { state } = useAuth()
  const manager = state.status === 'signedIn' && isManager(state.profile.role)
  const { data, failed, reload } = useMySales()
  const [editing, setEditing] = useState<Sale | null>(null)
  const { toast, show, hide } = useToast()

  if (!data) {
    return <p className={failed ? 'text-red-700' : 'text-stone-500'}>{failed ? es.common.loadError : es.common.loading}</p>
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-16">
      <h1 className="text-2xl font-semibold">{es.sale.myToday}</h1>
      <MyTotals sales={data.sales} />

      {data.sales.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-stone-500 shadow-sm">{es.sale.noneToday}</p>
      ) : (
        groupTickets(data.sales).map((items) => (
          <TicketCard key={items[0].ticket_id} items={items} edits={data.edits} onEdit={setEditing} />
        ))
      )}

      {data.cashOuts.length > 0 && (
        <section className="rounded-xl border border-stone-200 bg-white shadow-sm">
          <h2 className="border-b border-stone-100 px-4 py-3 font-semibold">{es.cashOut.plural}</h2>
          <CashOutList items={data.cashOuts} />
        </section>
      )}

      {editing && (
        <EditSaleDialog
          sale={editing}
          manager={manager}
          onClose={() => setEditing(null)}
          onDone={(status) => {
            setEditing(null)
            show(status === 'approved' ? es.sale.editSaved : es.sale.editSent)
            void reload()
          }}
        />
      )}
      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

function TicketCard({ items, edits, onEdit }: { items: Sale[]; edits: Map<number, EditState>; onEdit: (s: Sale) => void }) {
  const first = items[0]
  const paid = cashNote(items)
  return (
    <article className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
      <header className="flex items-baseline justify-between gap-3 bg-stone-50 px-4 py-3">
        <div>
          <div className="font-semibold">{formatTime(first.created_at)}</div>
          {items.length > 1 && <div className="text-sm text-stone-500">{t(es.sale.ticketOf, { n: items.length })}</div>}
          {isPastDate(first) && (
            <div className="text-sm font-semibold text-amber-900">📅 {t(es.sale.pastTag, { date: formatDate(first.sold_at) })}</div>
          )}
        </div>
        <div className="text-right text-xl font-semibold tabular-nums">
          {totalsOf(items)
            .map((x) => formatMoney(x.total, x.currency))
            .join(' + ')}
        </div>
      </header>
      <div className="divide-y divide-stone-100">
        {items.map((s) => (
          <ItemDetail key={s.id} sale={s} edit={edits.get(s.id)} onEdit={onEdit} />
        ))}
      </div>
      {paid && <p className="border-t border-stone-100 px-4 py-3 text-stone-700 tabular-nums">💵 {paid}</p>}
    </article>
  )
}

function ItemDetail({ sale: s, edit, onEdit }: { sale: Sale; edit: EditState | undefined; onEdit: (s: Sale) => void }) {
  const f = es.notices.fields
  const rows: [string, string][] = [
    [f.material, es.material[s.material]],
    ...(s.purity ? [[es.sale.purity, s.purity] as [string, string]] : []),
    ...(s.grams != null ? [[f.grams, `${gramsFormat.format(s.grams)} g`] as [string, string]] : []),
    [f.quantity, String(s.quantity)],
    ...(s.suggested_amount != null && !isGift(s)
      ? [[es.sale.suggested, formatMoney(s.suggested_amount, s.currency)] as [string, string]]
      : []),
    ...(isGift(s) ? [] : [[f.payment, es.payment[s.payment_method]] as [string, string]]),
  ]
  return (
    <div className={`space-y-3 px-4 py-4 ${s.voided ? 'text-stone-400' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={`text-lg font-semibold ${s.voided ? 'line-through' : ''}`}>{s.categories?.name}</h2>
          {s.product_name && <p className="wrap-break-word text-stone-600">{s.product_name}</p>}
        </div>
        <div className={`shrink-0 text-lg font-semibold tabular-nums ${s.voided ? 'line-through' : ''}`}>
          {isGift(s) && '🎁 '}
          {formatPrice(s.amount, s.currency)}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-stone-500">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {s.voided ? (
        <p className="text-sm font-semibold text-red-700">{es.sale.voided}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <EditTag sale={s} edit={edit} />
          {edit?.status !== 'pending' && (
            <button
              type="button"
              onClick={() => onEdit(s)}
              className="ml-auto rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium hover:border-stone-500"
            >
              {es.sale.edit}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
