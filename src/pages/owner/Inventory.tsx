import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Modal } from '../../components/Modal'
import { Toast } from '../../components/Toast'
import { useToast } from '../../components/useToast'
import { es, t, type Material } from '../../i18n/es'
import {
  adjustStock,
  fetchCategories,
  fetchMovements,
  fetchStock,
  type Category,
  type Movement,
  type StockRow,
} from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { isManager } from '../../lib/types'

const MATERIALS: Material[] = ['gold', 'silver', 'other']
const LOW_STOCK = 2 // at or below this, the cell is flagged "Quedan pocas"

interface Data {
  categories: Category[]
  stock: StockRow[]
  movements: Movement[]
}

type Dialog = { mode: 'restock' | 'adjustment'; categoryId?: number; material?: Material }

/**
 * Stock per category × material. The owner and the developer also get "Agregar stock", count
 * adjustments and recent movements; employees only look (the database enforces it too).
 */
export default function Inventory() {
  const { state } = useAuth()
  const manager = state.status === 'signedIn' && isManager(state.profile.role)
  const [data, setData] = useState<Data | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [version, setVersion] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const { toast, show, hide } = useToast()

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchCategories(true), fetchStock(), manager ? fetchMovements() : []]).then(
      ([categories, stock, movements]) => !cancelled && setData({ categories, stock, movements }),
      () => !cancelled && setLoadError(true),
    )
    return () => {
      cancelled = true
    }
  }, [version, manager])

  if (loadError) return <p className="text-red-700">{es.common.loadError}</p>
  if (!data) return <p className="text-stone-500">{es.common.loading}</p>

  const qty = (categoryId: number, m: Material) =>
    data.stock.find((s) => s.category_id === categoryId && s.material === m)?.qty ?? 0
  // Categories that track stock; inactive ones only if they still hold pieces.
  const cats = data.categories.filter(
    (c) => c.tracks_stock && (c.active || MATERIALS.some((m) => qty(c.id, m) !== 0)),
  )
  const grandTotal = cats.reduce((s, c) => s + MATERIALS.reduce((x, m) => x + qty(c.id, m), 0), 0)

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{es.inventory.title}</h1>
          <p className="text-sm text-stone-500">{es.inventory.intro}</p>
        </div>
        {manager && <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setDialog({ mode: 'adjustment' })}
            className="rounded-xl border border-stone-900 px-4 py-2.5 font-medium hover:bg-stone-900 hover:text-gold-300"
          >
            {es.inventory.adjust}
          </button>
          <button
            type="button"
            onClick={() => setDialog({ mode: 'restock' })}
            className="rounded-xl bg-gold-500 px-4 py-2.5 font-semibold text-black hover:bg-gold-400"
          >
            + {es.inventory.addStock}
          </button>
        </div>}
      </div>

      <section className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full text-left">
          <thead className="border-b border-stone-200 bg-stone-50 text-sm text-stone-600">
            <tr>
              <th className="px-3 py-3 font-semibold sm:px-4">{es.inventory.category}</th>
              {MATERIALS.map((m) => (
                <th key={m} className="px-1 py-3 text-right font-semibold sm:px-3">
                  {es.material[m]}
                </th>
              ))}
              <th className="px-3 py-3 text-right font-semibold sm:px-4">{es.inventory.total}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {cats.map((c) => (
              <tr key={c.id}>
                <th scope="row" className="px-3 py-3 font-medium leading-tight sm:px-4">
                  {c.name}
                </th>
                {MATERIALS.map((m) => {
                  const offered = c.materials.includes(m)
                  const n = qty(c.id, m)
                  if (!offered && n === 0)
                    return (
                      <td key={m} className="px-1 py-3 text-right text-xs text-stone-300 sm:px-3" title={es.inventory.notOffered}>
                        —
                      </td>
                    )
                  const status = n < 0 ? 'negative' : n <= LOW_STOCK ? 'low' : null
                  const look = `inline-flex min-w-11 items-center justify-end gap-0.5 rounded-lg px-1.5 py-2 text-base sm:min-w-14 sm:gap-1 sm:px-2 sm:text-lg font-semibold tabular-nums ${
                    status === 'negative' ? 'text-red-700' : status === 'low' ? 'text-amber-700' : ''
                  }`
                  const content = (
                    <>
                      {status && <span aria-hidden className="text-xs sm:text-base">{status === 'negative' ? '⛔' : '⚠'}</span>}
                      {n}
                      {status && <span className="sr-only">{es.inventory[status]}</span>}
                    </>
                  )
                  return (
                    <td key={m} className="px-0 py-1 text-right sm:px-1">
                      {manager ? (
                        <button
                          type="button"
                          onClick={() => setDialog({ mode: 'restock', categoryId: c.id, material: m })}
                          title={status ? es.inventory[status] : es.inventory.addStock}
                          className={`${look} hover:bg-gold-200/40`}
                        >
                          {content}
                        </button>
                      ) : (
                        <span title={status ? es.inventory[status] : undefined} className={look}>
                          {content}
                        </span>
                      )}
                    </td>
                  )
                })}
                <td className="px-3 py-3 text-right font-semibold tabular-nums sm:px-4">
                  {MATERIALS.reduce((x, m) => x + qty(c.id, m), 0)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-stone-200 bg-stone-50">
            <tr>
              <th scope="row" className="px-4 py-3 font-semibold" colSpan={4}>
                {es.inventory.grandTotal}
              </th>
              <td className="px-4 py-3 text-right text-lg font-bold tabular-nums">{grandTotal}</td>
            </tr>
          </tfoot>
        </table>
      </section>
      <p className="-mt-3 flex flex-wrap gap-x-4 text-xs text-stone-500">
        <span>⚠ {es.inventory.low}</span>
        <span>⛔ {es.inventory.negative}</span>
      </p>

      {manager && <section className="rounded-xl border border-stone-200 bg-white shadow-sm">
        <h2 className="border-b border-stone-100 px-4 py-3 text-lg font-semibold">{es.inventory.history}</h2>
        {data.movements.length === 0 ? (
          <p className="p-6 text-center text-stone-500">{es.inventory.noMovements}</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {data.movements.map((mv) => (
              <li key={mv.id} className="flex items-start gap-3 px-4 py-2.5">
                <span
                  className={`w-12 shrink-0 text-right text-lg font-semibold tabular-nums ${mv.delta > 0 ? 'text-emerald-700' : 'text-stone-700'}`}
                >
                  {mv.delta > 0 ? `+${mv.delta}` : mv.delta}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {mv.categories?.name} · {es.material[mv.material]}
                    <span className="ml-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs font-medium text-stone-600">
                      {es.inventory.reason[mv.reason]}
                    </span>
                  </div>
                  <div className="text-sm text-stone-500">
                    {formatDateTime(mv.created_at)} · {mv.profiles?.full_name || mv.profiles?.username}
                    {mv.note && ` · ${mv.note}`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>}

      {dialog && (
        <StockDialog
          dialog={dialog}
          categories={cats.filter((c) => c.active)}
          qty={qty}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null)
            setVersion((v) => v + 1)
            show(es.inventory.saved)
          }}
        />
      )}
      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

function StockDialog({
  dialog,
  categories,
  qty,
  onClose,
  onDone,
}: {
  dialog: Dialog
  categories: Category[]
  qty: (categoryId: number, m: Material) => number
  onClose: () => void
  onDone: () => void
}) {
  const [categoryId, setCategoryId] = useState<number | ''>(dialog.categoryId ?? '')
  const category = categories.find((c) => c.id === categoryId)
  const [material, setMaterial] = useState<Material | null>(dialog.material ?? null)
  const offered = category?.materials ?? []
  const pickedMaterial = material && offered.includes(material) ? material : offered.length === 1 ? offered[0] : null
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const restock = dialog.mode === 'restock'
  const current = category && pickedMaterial ? qty(category.id, pickedMaterial) : null

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const n = Number(amount)
    if (!category || !pickedMaterial || amount.trim() === '' || !Number.isInteger(n) || (restock ? n <= 0 : n < 0)) {
      return setError(es.inventory.invalidQty)
    }
    const delta = restock ? n : n - (current ?? 0)
    if (delta === 0) return setError(es.inventory.noChange)
    setBusy(true)
    setError(null)
    try {
      await adjustStock(category.id, pickedMaterial, delta, dialog.mode, note.trim())
      onDone()
    } catch {
      setError(es.inventory.error)
      setBusy(false)
    }
  }

  const field = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-lg outline-none focus:border-gold-500'

  return (
    <Modal title={restock ? es.inventory.addStock : es.inventory.adjust} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.inventory.category}</span>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}
            className={field}
          >
            <option value="">—</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        {category && (
          <div className="space-y-1">
            <span className="block text-sm font-medium text-stone-600">{es.inventory.material}</span>
            <div className="flex gap-2">
              {offered.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={pickedMaterial === m}
                  onClick={() => setMaterial(m)}
                  className={`flex-1 rounded-lg border px-3 py-2.5 font-medium ${
                    pickedMaterial === m ? 'border-stone-900 bg-stone-900 text-gold-300' : 'border-stone-300 bg-white'
                  }`}
                >
                  {es.material[m]}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{restock ? es.inventory.bought : es.inventory.counted}</span>
          <input
            data-autofocus={dialog.material != null ? true : undefined}
            type="number"
            inputMode="numeric"
            min={restock ? 1 : 0}
            step={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={field}
          />
          {current != null && <span className="block text-sm text-stone-500">{t(es.inventory.current, { n: current })}</span>}
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.inventory.note}</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-gold-500 px-6 py-3 font-semibold text-black hover:bg-gold-400 disabled:opacity-60"
        >
          {es.inventory.save}
        </button>
      </form>
    </Modal>
  )
}
