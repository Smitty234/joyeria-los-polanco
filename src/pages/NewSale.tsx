import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { CashOutDialog } from '../components/CashOutDialog'
import { EditSaleDialog } from '../components/EditSaleDialog'
import { CashOutList, EditTag, MyTotals } from '../components/MySalesParts'
import { SaleForm } from '../components/SaleForm'
import { Toast } from '../components/Toast'
import { useMySales, type MySalesData } from '../components/useMySales'
import { useToast } from '../components/useToast'
import { es, t } from '../i18n/es'
import {
  loadSaleRefs,
  recordTicket,
  type EditState,
  type Sale,
  type SaleRefs,
} from '../lib/api'
import { formatDate, formatMoney, formatTime } from '../lib/format'
import { fromDateInput } from '../lib/periods'
import { cashNote, describeMaterial, formatPrice, groupTickets, isGift, isPastDate, totalsOf } from '../lib/tickets'
import { isManager } from '../lib/types'

/** "Nueva venta": used by employees, the owner and the developer. Below it, the user's own sales today. */
export default function NewSale() {
  const { state } = useAuth()
  const manager = state.status === 'signedIn' && isManager(state.profile.role)

  const [refs, setRefs] = useState<SaleRefs | null>(null)
  const [loadError, setLoadError] = useState(false)
  const mySales = useMySales()
  const [cashOut, setCashOut] = useState(false)
  const [editing, setEditing] = useState<Sale | null>(null)
  const { toast, show, hide } = useToast()

  useEffect(() => {
    let cancelled = false
    loadSaleRefs().then(
      (r) => !cancelled && setRefs(r),
      () => !cancelled && setLoadError(true),
    )
    return () => {
      cancelled = true
    }
  }, [])

  if (loadError) return <p className="py-10 text-center text-red-700">{es.sale.loadError}</p>
  if (!refs) return <p className="py-10 text-center text-stone-500">{es.common.loading}</p>

  return (
    <div className="grid gap-8 pb-16 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">{es.nav.newSale}</h1>
          <button
            type="button"
            onClick={() => setCashOut(true)}
            className="shrink-0 rounded-lg border border-stone-900 px-4 py-2 text-sm font-medium hover:bg-stone-900 hover:text-gold-300"
          >
            − {es.cashOut.title}
          </button>
        </div>
        <SaleForm
          refs={refs}
          submitLabel={es.sale.submit}
          submittingLabel={es.sale.submitting}
          onSave={async (items, ticket) => {
            await recordTicket(items, ticket)
            const total = items.reduce((a, i) => a + i.amount, 0)
            const day = ticket.soldOn ? fromDateInput(ticket.soldOn) : null
            show(`${es.sale.recorded}: ${formatPrice(total, ticket.currency)}${day ? ` · ${formatDate(day)}` : ''}`)
            window.scrollTo({ top: 0, behavior: 'smooth' })
            // Not awaited: the form must clear at once, or a slow reload would wipe the next sale.
            void mySales.reload()
          }}
        />
      </div>

      <MySalesToday data={mySales.data} failed={mySales.failed} onEdit={setEditing} />

      {cashOut && (
        <CashOutDialog
          onClose={() => setCashOut(false)}
          onDone={(amount, currency) => {
            setCashOut(false)
            show(`${es.cashOut.saved}: ${formatMoney(-amount, currency)}`)
            void mySales.reload()
          }}
        />
      )}

      {editing && (
        <EditSaleDialog
          sale={editing}
          manager={manager}
          onClose={() => setEditing(null)}
          onDone={(status) => {
            setEditing(null)
            show(status === 'approved' ? es.sale.editSaved : es.sale.editSent)
            void mySales.reload()
          }}
        />
      )}
      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

function MySalesToday({ data, failed, onEdit }: { data: MySalesData | null; failed: boolean; onEdit: (s: Sale) => void }) {
  const sales = data?.sales

  return (
    <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{es.sale.myToday}</h2>
        <Link to="/mis-ventas" className="py-1 text-sm font-semibold text-gold-700 underline underline-offset-2">
          {es.sale.seeDetails}
        </Link>
      </div>
      {sales && <MyTotals sales={sales} />}
      {sales == null ? (
        <p className={failed ? 'text-red-700' : 'text-stone-500'}>{failed ? es.common.loadError : es.common.loading}</p>
      ) : sales.length === 0 ? (
        <p className="text-stone-500">{es.sale.noneToday}</p>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
          {groupTickets(sales).map((items) => (
            <li key={items[0].ticket_id}>
              {items.length > 1 && (
                <div className="flex justify-between gap-3 bg-stone-50 px-4 py-1.5 text-xs font-semibold text-stone-600">
                  <span>{t(es.sale.ticketOf, { n: items.length })}</span>
                  <span className="tabular-nums">
                    {totalsOf(items)
                      .map((x) => formatMoney(x.total, x.currency))
                      .join(' + ')}
                  </span>
                </div>
              )}
              {items.map((s) => (
                <MySaleLine key={s.id} sale={s} edit={data?.edits.get(s.id)} onEdit={onEdit} />
              ))}
              {cashNote(items) && <p className="px-4 pb-3 text-xs text-stone-500 tabular-nums">💵 {cashNote(items)}</p>}
            </li>
          ))}
        </ul>
      )}
      {data && data.cashOuts.length > 0 && (
        <section className="rounded-xl border border-stone-200 bg-white">
          <h3 className="border-b border-stone-100 px-4 py-2 text-sm font-semibold">{es.cashOut.plural}</h3>
          <CashOutList items={data.cashOuts} />
        </section>
      )}
    </aside>
  )
}

function MySaleLine({ sale: s, edit, onEdit }: { sale: Sale; edit: EditState | undefined; onEdit: (s: Sale) => void }) {
  return (
    <div className={`px-4 py-3 ${s.voided ? 'opacity-50' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className={`font-medium ${s.voided ? 'line-through' : ''}`}>
            {s.categories?.name}
            {s.quantity > 1 && <span className="text-stone-500"> × {s.quantity}</span>}
          </div>
          <div className="text-sm wrap-break-word text-stone-500">
            {formatTime(s.created_at)} · {describeMaterial(s)}
            {s.product_name ? ` · ${s.product_name}` : ''}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-semibold tabular-nums">{formatPrice(s.amount, s.currency)}</div>
          <div className="text-xs text-stone-500">{s.voided ? es.sale.voided : isGift(s) ? '🎁' : es.payment[s.payment_method]}</div>
        </div>
      </div>
      {isPastDate(s) && (
        <div className="mt-1 text-xs font-semibold text-amber-900">📅 {t(es.sale.pastTag, { date: formatDate(s.sold_at) })}</div>
      )}
      {!s.voided && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <EditTag sale={s} edit={edit} />
          {edit?.status !== 'pending' && (
            <button
              type="button"
              onClick={() => onEdit(s)}
              className="ml-auto rounded-md px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100"
            >
              {es.sale.edit}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
