import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { EditSaleDialog } from '../components/EditSaleDialog'
import { SaleForm } from '../components/SaleForm'
import { Toast } from '../components/Toast'
import { useToast } from '../components/useToast'
import { es, t } from '../i18n/es'
import {
  fetchEditStates,
  fetchSalesBySeller,
  loadSaleRefs,
  recordTicket,
  type EditState,
  type Sale,
  type SaleRefs,
} from '../lib/api'
import { formatDate, formatMoney, formatTime } from '../lib/format'
import { fromDateInput, managuaDayRange } from '../lib/periods'
import { cashNote, describeMaterial, formatPrice, groupTickets, isGift, isPastDate, totalsOf } from '../lib/tickets'
import { isManager } from '../lib/types'

interface MySales {
  sales: Sale[]
  edits: Map<number, EditState>
}

/** "Nueva venta": used by employees, the owner and the developer. Below it, the user's own sales today. */
export default function NewSale() {
  const { state } = useAuth()
  const userId = state.status === 'signedIn' ? state.profile.id : null
  const manager = state.status === 'signedIn' && isManager(state.profile.role)

  const [refs, setRefs] = useState<SaleRefs | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [mySales, setMySales] = useState<MySales | null>(null)
  const [editing, setEditing] = useState<Sale | null>(null)
  const { toast, show, hide } = useToast()

  const fetchMySales = useCallback(async (): Promise<MySales> => {
    if (!userId) return { sales: [], edits: new Map() }
    const { from, to } = managuaDayRange()
    const sales = await fetchSalesBySeller(userId, from, to).catch(() => [] as Sale[])
    const edits = await fetchEditStates(sales.map((s) => s.id)).catch(() => new Map<number, EditState>())
    return { sales, edits }
  }, [userId])

  useEffect(() => {
    let cancelled = false
    loadSaleRefs().then(
      (r) => !cancelled && setRefs(r),
      () => !cancelled && setLoadError(true),
    )
    void fetchMySales().then((s) => !cancelled && setMySales(s))
    return () => {
      cancelled = true
    }
  }, [fetchMySales])

  if (loadError) return <p className="py-10 text-center text-red-700">{es.sale.loadError}</p>
  if (!refs) return <p className="py-10 text-center text-stone-500">{es.common.loading}</p>

  return (
    <div className="grid gap-8 pb-16 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold">{es.nav.newSale}</h1>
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
            void fetchMySales().then(setMySales)
          }}
        />
      </div>

      <MySalesToday data={mySales} onEdit={setEditing} />

      {editing && (
        <EditSaleDialog
          sale={editing}
          manager={manager}
          onClose={() => setEditing(null)}
          onDone={async (status) => {
            setEditing(null)
            show(status === 'approved' ? es.sale.editSaved : es.sale.editSent)
            setMySales(await fetchMySales())
          }}
        />
      )}
      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

function MySalesToday({ data, onEdit }: { data: MySales | null; onEdit: (s: Sale) => void }) {
  const sales = data?.sales
  // Sales typed in today with a past date are listed (to check or correct them) but don't count for today.
  const totals = totalsOf((sales ?? []).filter((s) => !isPastDate(s)))

  return (
    <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
      <h2 className="text-lg font-semibold">{es.sale.myToday}</h2>
      {totals.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {totals.map((x) => (
            <div key={x.currency} className="rounded-lg bg-stone-900 px-3 py-2 text-gold-200">
              <span className="text-lg font-semibold tabular-nums">{formatMoney(x.total, x.currency)}</span>
              <span className="ml-2 text-xs text-stone-400">({x.count})</span>
            </div>
          ))}
        </div>
      )}
      {sales == null ? (
        <p className="text-stone-500">{es.common.loading}</p>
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
          <div className="truncate text-sm text-stone-500">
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

/** "Corrección pendiente" / "Corrección rechazada" (with the owner's note) / "Corregida". */
function EditTag({ sale, edit }: { sale: Sale; edit: EditState | undefined }) {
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
