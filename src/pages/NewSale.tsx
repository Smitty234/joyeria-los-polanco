import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { EditSaleDialog } from '../components/EditSaleDialog'
import { SaleForm } from '../components/SaleForm'
import { Toast } from '../components/Toast'
import { useToast } from '../components/useToast'
import { es, type Currency } from '../i18n/es'
import {
  fetchEditStates,
  fetchSalesBySeller,
  loadSaleRefs,
  recordSale,
  type EditState,
  type Sale,
  type SaleRefs,
} from '../lib/api'
import { formatMoney, formatTime } from '../lib/format'
import { managuaDayRange } from '../lib/periods'
import { isManager } from '../lib/types'

const CURRENCIES: Currency[] = ['NIO', 'USD']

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
          onSave={async (sale) => {
            await recordSale(sale)
            show(`${es.sale.recorded}: ${formatMoney(sale.amount, sale.currency)}`)
            window.scrollTo({ top: 0, behavior: 'smooth' })
            setMySales(await fetchMySales())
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
  const valid = (sales ?? []).filter((s) => !s.voided)
  const totals = CURRENCIES.map((c) => ({
    currency: c,
    total: valid.filter((s) => s.currency === c).reduce((a, s) => a + s.amount, 0),
    count: valid.filter((s) => s.currency === c).length,
  })).filter((t) => t.count > 0)

  return (
    <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
      <h2 className="text-lg font-semibold">{es.sale.myToday}</h2>
      {totals.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {totals.map((t) => (
            <div key={t.currency} className="rounded-lg bg-stone-900 px-3 py-2 text-gold-200">
              <span className="text-lg font-semibold tabular-nums">{formatMoney(t.total, t.currency)}</span>
              <span className="ml-2 text-xs text-stone-400">({t.count})</span>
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
          {sales.map((s) => {
            const edit = data?.edits.get(s.id)
            return (
              <li key={s.id} className={`px-4 py-3 ${s.voided ? 'opacity-50' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`font-medium ${s.voided ? 'line-through' : ''}`}>
                      {s.categories?.name}
                      {s.quantity > 1 && <span className="text-stone-500"> × {s.quantity}</span>}
                    </div>
                    <div className="truncate text-sm text-stone-500">
                      {formatTime(s.created_at)} · {es.material[s.material]}
                      {s.purity ? ` ${s.purity}` : ''}
                      {s.grams ? ` · ${s.grams} g` : ''}
                      {s.product_name ? ` · ${s.product_name}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-semibold tabular-nums">{formatMoney(s.amount, s.currency)}</div>
                    <div className="text-xs text-stone-500">{s.voided ? es.sale.voided : es.payment[s.payment_method]}</div>
                  </div>
                </div>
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
              </li>
            )
          })}
        </ul>
      )}
    </aside>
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
