import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Toast } from '../../components/Toast'
import { useToast } from '../../components/useToast'
import { es } from '../../i18n/es'
import {
  addMetalPrice,
  fetchExchangeRate,
  fetchMetalPrices,
  updateExchangeRate,
  updateMetalPrice,
  type Metal,
  type MetalPrice,
} from '../../lib/api'
import { formatDateTime, formatMoney } from '../../lib/format'
import { parseDecimal } from '../../lib/pricing'

const METALS: Metal[] = ['gold', 'silver']

const fetchPricesAndRate = () => Promise.all([fetchMetalPrices(true), fetchExchangeRate()])

const inputClass =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-right text-lg tabular-nums outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40'

/** Owner: price per gram (C$) for each purity, and the C$/US$ exchange rate. */
export default function PricesSection() {
  const [prices, setPrices] = useState<MetalPrice[] | null>(null)
  const [rate, setRate] = useState<{ rate: number | null; updated_at: string } | null>(null)
  const [loadError, setLoadError] = useState(false)
  // Text being edited, by row id; the rate is under key 'rate'.
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [activeDraft, setActiveDraft] = useState<Record<number, boolean>>({})
  const [saving, setSaving] = useState(false)
  const { toast, show, hide } = useToast()

  const apply = useCallback(([p, r]: [MetalPrice[], { rate: number | null; updated_at: string }]) => {
    setPrices(p)
    setRate(r)
    setDraft({})
    setActiveDraft({})
    setLoadError(false)
  }, [])

  const load = useCallback(async () => apply(await fetchPricesAndRate()), [apply])

  useEffect(() => {
    let cancelled = false
    fetchPricesAndRate().then(
      (data) => !cancelled && apply(data),
      () => !cancelled && setLoadError(true),
    )
    return () => {
      cancelled = true
    }
  }, [apply])

  if (loadError) return <p className="text-red-700">{es.sale.loadError}</p>
  if (!prices || !rate) return <p className="text-stone-500">{es.common.loading}</p>

  const textFor = (p: MetalPrice) => draft[p.id] ?? (p.price_per_gram?.toString() ?? '')
  const rateText = draft.rate ?? (rate.rate?.toString() ?? '')
  const rateNum = parseDecimal(rateText)

  async function onSave() {
    if (!prices || !rate) return
    const priceChanges: { id: number; patch: Partial<Pick<MetalPrice, 'price_per_gram' | 'active'>> }[] = []
    for (const p of prices) {
      const patch: Partial<Pick<MetalPrice, 'price_per_gram' | 'active'>> = {}
      if (draft[p.id] !== undefined) {
        const n = parseDecimal(draft[p.id])
        if (draft[p.id].trim() === '') patch.price_per_gram = null
        else if (n == null || n <= 0) return show(es.prices.invalidNumber, 'error')
        else if (n !== p.price_per_gram) patch.price_per_gram = n
      }
      if (activeDraft[p.id] !== undefined && activeDraft[p.id] !== p.active) patch.active = activeDraft[p.id]
      if (Object.keys(patch).length) priceChanges.push({ id: p.id, patch })
    }
    let newRate: number | null = null
    if (draft.rate !== undefined) {
      if (rateNum == null || rateNum <= 0) return show(es.prices.invalidNumber, 'error')
      if (rateNum !== rate.rate) newRate = rateNum
    }
    if (!priceChanges.length && newRate == null) return show(es.prices.noChanges)

    setSaving(true)
    try {
      for (const c of priceChanges) await updateMetalPrice(c.id, c.patch)
      if (newRate != null) await updateExchangeRate(newRate)
      show(es.prices.saved)
      await load()
    } catch {
      show(es.prices.saveError, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold">{es.prices.title}</h2>
        <p className="text-sm text-stone-500">{es.prices.intro}</p>
      </div>

      {/* Exchange rate */}
      <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <label htmlFor="rate" className="block font-medium">
          {es.prices.rate}
        </label>
        <div className="mt-2 flex items-center gap-3">
          <span className="text-stone-500">C$</span>
          <input
            id="rate"
            inputMode="decimal"
            value={rateText}
            onChange={(e) => setDraft((d) => ({ ...d, rate: e.target.value }))}
            className={`${inputClass} max-w-40`}
          />
          <span className="text-sm text-stone-500">= US$ 1</span>
        </div>
        <p className="mt-1 text-xs text-stone-500">
          {es.prices.rateHint} · {es.prices.updated}: {rate.rate == null ? es.prices.never : formatDateTime(rate.updated_at)}
        </p>
      </div>

      {/* Prices per metal */}
      {METALS.map((metal) => {
        const rows = prices.filter((p) => p.metal === metal)
        return (
          <div key={metal} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <h3 className="mb-3 text-lg font-semibold">{es.material[metal]}</h3>
            <ul className="divide-y divide-stone-100">
              {rows.map((p) => {
                const n = parseDecimal(textFor(p))
                const active = activeDraft[p.id] ?? p.active
                return (
                  <li key={p.id} className={`grid grid-cols-[4rem_1fr] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[4rem_12rem_1fr_auto] ${active ? '' : 'opacity-50'}`}>
                    <label htmlFor={`price-${p.id}`} className="text-lg font-semibold">
                      {p.purity}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-stone-500">C$</span>
                      <input
                        id={`price-${p.id}`}
                        inputMode="decimal"
                        placeholder="0.00"
                        value={textFor(p)}
                        onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                        className={inputClass}
                      />
                      <span className="text-sm whitespace-nowrap text-stone-500">{es.sale.perGram}</span>
                    </div>
                    <div className="col-start-2 text-xs text-stone-500 sm:col-start-auto">
                      {n && rateNum ? `≈ ${formatMoney(n / rateNum, 'USD')} ${es.sale.perGram} · ` : ''}
                      {es.prices.updated}: {p.price_per_gram == null ? es.prices.never : formatDateTime(p.updated_at)}
                    </div>
                    <label className="col-start-2 flex items-center gap-2 text-sm sm:col-start-auto">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={(e) => setActiveDraft((d) => ({ ...d, [p.id]: e.target.checked }))}
                        className="size-5 accent-gold-600"
                      />
                      {es.prices.active}
                    </label>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}

      <button
        type="button"
        onClick={() => void onSave()}
        disabled={saving}
        className="w-full rounded-xl bg-gold-500 px-4 py-3 text-lg font-semibold text-black hover:bg-gold-400 disabled:opacity-60 sm:w-auto sm:px-8"
      >
        {saving ? es.prices.saving : es.prices.save}
      </button>

      <AddPurityForm
        nextSortOrder={Math.max(0, ...prices.map((p) => p.sort_order)) + 10}
        onAdded={async () => {
          show(es.prices.added)
          await load()
        }}
        onError={(msg) => show(msg, 'error')}
      />

      <Toast toast={toast} onHide={hide} />
    </section>
  )
}

function AddPurityForm({
  nextSortOrder,
  onAdded,
  onError,
}: {
  nextSortOrder: number
  onAdded: () => Promise<void>
  onError: (msg: string) => void
}) {
  const [metal, setMetal] = useState<Metal>('gold')
  const [purity, setPurity] = useState('')
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const name = purity.trim().toUpperCase()
    const n = price.trim() ? parseDecimal(price) : null
    if (!name || (price.trim() && (n == null || n <= 0))) return onError(es.prices.invalidNumber)
    setBusy(true)
    try {
      await addMetalPrice(metal, name, n, nextSortOrder)
      setPurity('')
      setPrice('')
      await onAdded()
    } catch (err) {
      onError((err as { code?: string }).code === '23505' ? es.prices.duplicate : es.prices.saveError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="rounded-xl border border-dashed border-stone-300 p-4">
      <h3 className="mb-3 font-semibold">{es.prices.addTitle}</h3>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex overflow-hidden rounded-lg border border-stone-300">
          {METALS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetal(m)}
              aria-pressed={metal === m}
              className={`px-4 py-2.5 font-medium ${metal === m ? 'bg-stone-900 text-gold-300' : 'bg-white text-stone-700'}`}
            >
              {es.material[m]}
            </button>
          ))}
        </div>
        <input
          aria-label={es.prices.addPurity}
          placeholder={es.prices.addPurity}
          value={purity}
          onChange={(e) => setPurity(e.target.value)}
          className="w-36 rounded-lg border border-stone-300 bg-white px-3 py-2.5 outline-none focus:border-gold-500"
        />
        <input
          aria-label={es.prices.pricePerGram}
          placeholder={es.prices.pricePerGram}
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="w-40 rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-right outline-none focus:border-gold-500"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg border border-stone-900 px-5 py-2.5 font-medium hover:bg-stone-900 hover:text-gold-300 disabled:opacity-60"
        >
          {es.prices.add}
        </button>
      </div>
    </form>
  )
}
