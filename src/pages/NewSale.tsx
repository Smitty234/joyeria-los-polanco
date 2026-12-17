import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { Toast } from '../components/Toast'
import { useToast } from '../components/useToast'
import { es, type Currency, type Material, type PaymentMethod } from '../i18n/es'
import {
  fetchCategories,
  fetchExchangeRate,
  fetchMetalPrices,
  fetchSalesBySeller,
  recordSale,
  SaleError,
  type Category,
  type MetalPrice,
  type Sale,
} from '../lib/api'
import { formatMoney, formatTime } from '../lib/format'
import { managuaDayRange } from '../lib/periods'
import { applyPercent, parseDecimal, PRICE_ADJUST_PERCENTS, suggestedAmount } from '../lib/pricing'

const MATERIALS: Material[] = ['gold', 'silver', 'other']
const CURRENCIES: Currency[] = ['NIO', 'USD']
const PAYMENTS: PaymentMethod[] = ['cash', 'card']
const isMetal = (m: Material | null): m is 'gold' | 'silver' => m === 'gold' || m === 'silver'

interface RefData {
  categories: Category[]
  prices: MetalPrice[]
  rate: number | null
}

type ValidationKey = keyof typeof es.saleValidation

/** "Nueva venta": used by employees and the owner. Below it, the user's own sales today. */
export default function NewSale() {
  const { state } = useAuth()
  const userId = state.status === 'signedIn' ? state.profile.id : null

  const [refs, setRefs] = useState<RefData | null>(null)
  const [loadError, setLoadError] = useState(false)

  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [material, setMaterial] = useState<Material | null>(null)
  const [metalPriceId, setMetalPriceId] = useState<number | null>(null)
  const [gramsText, setGramsText] = useState('')
  const [currency, setCurrency] = useState<Currency>('NIO')
  const [percent, setPercent] = useState<number | null>(null)
  const [manualAmount, setManualAmount] = useState<string | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [productName, setProductName] = useState('')
  const [payment, setPayment] = useState<PaymentMethod | null>(null)
  const [invalid, setInvalid] = useState<ValidationKey | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [mySales, setMySales] = useState<Sale[] | null>(null)
  const { toast, show, hide } = useToast()

  const fetchMySales = useCallback(async () => {
    if (!userId) return []
    const { from, to } = managuaDayRange()
    return fetchSalesBySeller(userId, from, to).catch(() => [] as Sale[])
  }, [userId])

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchCategories(), fetchMetalPrices(), fetchExchangeRate()]).then(
      ([categories, prices, rate]) => !cancelled && setRefs({ categories, prices, rate: rate.rate }),
      () => !cancelled && setLoadError(true),
    )
    void fetchMySales().then((s) => !cancelled && setMySales(s))
    return () => {
      cancelled = true
    }
  }, [fetchMySales])

  if (loadError) return <p className="py-10 text-center text-red-700">{es.sale.loadError}</p>
  if (!refs) return <p className="py-10 text-center text-stone-500">{es.common.loading}</p>

  // --- Derived values ---------------------------------------------------------
  const category = refs.categories.find((c) => c.id === categoryId) ?? null
  const metalPrices = isMetal(material) ? refs.prices.filter((p) => p.metal === material) : []
  const metalPrice = metalPrices.find((p) => p.id === metalPriceId) ?? null
  const grams = parseDecimal(gramsText, true)
  const suggested =
    isMetal(material) && metalPrice && grams ? suggestedAmount(grams, metalPrice.price_per_gram, currency, refs.rate) : null
  const amountText = manualAmount ?? (suggested != null ? applyPercent(suggested, percent ?? 0).toFixed(2) : '')
  const amount = parseDecimal(amountText)

  // --- Handlers ---------------------------------------------------------------
  function chooseCategory(c: Category) {
    setCategoryId(c.id)
    setInvalid(null)
    const next = c.materials.length === 1 ? c.materials[0] : material && c.materials.includes(material) ? material : null
    chooseMaterial(next)
  }

  function chooseMaterial(m: Material | null) {
    setMaterial(m)
    setInvalid(null)
    if (isMetal(m)) {
      // Prefer the first purity that already has a price.
      const ofMetal = refs!.prices.filter((p) => p.metal === m)
      const first = ofMetal.find((p) => p.price_per_gram != null) ?? ofMetal[0]
      setMetalPriceId((cur) => (refs!.prices.some((p) => p.id === cur && p.metal === m) ? cur : (first?.id ?? null)))
    } else {
      setMetalPriceId(null)
      setGramsText('')
      setPercent(null)
    }
  }

  function resetForm() {
    setCategoryId(null)
    setMaterial(null)
    setMetalPriceId(null)
    setGramsText('')
    setPercent(null)
    setManualAmount(null)
    setQuantity(1)
    setProductName('')
    setPayment(null)
    setInvalid(null)
  }

  function validate(): ValidationKey | null {
    if (!category) return 'category'
    if (!material) return 'material'
    if (isMetal(material)) {
      if (!metalPrice) return 'purity'
      if (!grams || grams <= 0) return 'grams'
    }
    if (!amount || amount <= 0) return 'price'
    if (!payment) return 'payment'
    return null
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const problem = validate()
    setInvalid(problem)
    if (problem || !category || !material || !payment || !amount) return

    setSubmitting(true)
    try {
      await recordSale({
        categoryId: category.id,
        material,
        amount,
        currency,
        paymentMethod: payment,
        quantity,
        productName,
        metalPriceId: isMetal(material) ? metalPriceId : null,
        grams: isMetal(material) ? grams : null,
      })
      show(`${es.sale.recorded}: ${formatMoney(amount, currency)}`)
      resetForm()
      window.scrollTo({ top: 0, behavior: 'smooth' })
      setMySales(await fetchMySales())
    } catch (err) {
      show(es.saleError[err instanceof SaleError ? err.key : 'unknown'], 'error')
    } finally {
      setSubmitting(false)
    }
  }

  // --- UI -----------------------------------------------------------------------
  return (
    <div className="grid gap-8 pb-16 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form onSubmit={onSubmit} className="space-y-6" noValidate>
        <h1 className="text-2xl font-semibold">{es.nav.newSale}</h1>

        <Field label={es.sale.category} error={invalid === 'category'}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {refs.categories.map((c) => (
              <Choice key={c.id} selected={c.id === categoryId} onClick={() => chooseCategory(c)} tall>
                {c.name}
              </Choice>
            ))}
          </div>
        </Field>

        {category && (
          <Field label={es.sale.material} error={invalid === 'material'}>
            <div className="grid grid-cols-3 gap-2">
              {MATERIALS.filter((m) => category.materials.includes(m)).map((m) => (
                <Choice key={m} selected={material === m} onClick={() => chooseMaterial(m)}>
                  {es.material[m]}
                </Choice>
              ))}
            </div>
          </Field>
        )}

        {isMetal(material) && (
          <>
            <Field label={es.sale.purity} error={invalid === 'purity'}>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {metalPrices.map((p) => (
                  <Choice key={p.id} selected={p.id === metalPriceId} onClick={() => setMetalPriceId(p.id)}>
                    <span className="block text-lg">{p.purity}</span>
                    <span className="block text-xs font-normal opacity-70">
                      {p.price_per_gram == null ? es.sale.noPrice : `${formatMoney(p.price_per_gram, 'NIO')} ${es.sale.perGram}`}
                    </span>
                  </Choice>
                ))}
              </div>
            </Field>

            <Field label={es.sale.grams} htmlFor="grams" hint={es.sale.gramsHint} error={invalid === 'grams'}>
              <input
                id="grams"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={gramsText}
                onChange={(e) => {
                  setGramsText(e.target.value)
                  setInvalid(null)
                }}
                className="w-40 rounded-lg border border-stone-300 bg-white px-4 py-3 text-right text-2xl tabular-nums outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
              />
            </Field>
          </>
        )}

        {category && material && (
          <>
            <Field label={es.sale.currency}>
              <div className="grid max-w-xs grid-cols-2 gap-2">
                {CURRENCIES.map((c) => (
                  <Choice key={c} selected={currency === c} onClick={() => setCurrency(c)}>
                    {c === 'NIO' ? 'C$' : 'US$'}
                  </Choice>
                ))}
              </div>
            </Field>

            {isMetal(material) && metalPrice && grams ? (
              suggested != null ? (
                <div className="rounded-xl border border-gold-300 bg-gold-200/30 px-4 py-3">
                  <div className="text-sm text-stone-600">{es.sale.suggested}</div>
                  <div className="text-2xl font-semibold tabular-nums">{formatMoney(suggested, currency)}</div>
                  <div className="text-xs text-stone-500">
                    {grams} g × {formatMoney(metalPrice.price_per_gram!, 'NIO')}
                    {currency === 'USD' && refs.rate ? ` ÷ ${refs.rate}` : ''}
                  </div>
                </div>
              ) : (
                <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
                  {metalPrice.price_per_gram == null ? es.sale.missingPrice : es.sale.missingRate}
                </p>
              )
            ) : null}

            <Field label={es.sale.price} htmlFor="amount" error={invalid === 'price'}>
              <div className="flex items-center gap-2">
                <span className="text-xl text-stone-500">{currency === 'NIO' ? 'C$' : 'US$'}</span>
                <input
                  id="amount"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={amountText}
                  onChange={(e) => {
                    setManualAmount(e.target.value)
                    setPercent(null)
                    setInvalid(null)
                  }}
                  className="w-48 rounded-lg border border-stone-300 bg-white px-4 py-3 text-right text-2xl tabular-nums outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
                />
              </div>
              {suggested != null && (
                <div className="mt-3" role="group" aria-label={es.sale.adjust}>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                    {PRICE_ADJUST_PERCENTS.map((p) => {
                      const on = percent === p && manualAmount == null
                      return (
                        <button
                          key={p}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            setPercent(on ? null : p)
                            setManualAmount(null)
                          }}
                          className={`rounded-lg border py-2 text-sm font-semibold tabular-nums transition ${
                            on
                              ? 'border-stone-900 bg-stone-900 text-gold-300'
                              : p < 0
                                ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {p > 0 ? `+${p}` : p}%
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </Field>

            <Field label={es.sale.quantity}>
              <div className="flex items-center gap-3">
                <StepButton label={es.sale.less} onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
                  −
                </StepButton>
                <span className="w-10 text-center text-2xl font-semibold tabular-nums" aria-live="polite">
                  {quantity}
                </span>
                <StepButton label={es.sale.more} onClick={() => setQuantity((q) => q + 1)}>
                  +
                </StepButton>
              </div>
            </Field>

            <Field label={es.sale.productName} htmlFor="product">
              <input
                id="product"
                autoComplete="off"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
              />
            </Field>

            <Field label={es.sale.payment} error={invalid === 'payment'}>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENTS.map((p) => (
                  <Choice
                    key={p}
                    selected={payment === p}
                    onClick={() => {
                      setPayment(p)
                      setInvalid(null)
                    }}
                    tall
                  >
                    {es.payment[p]}
                  </Choice>
                ))}
              </div>
            </Field>
          </>
        )}

        {invalid && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 font-medium text-red-800">
            {es.saleValidation[invalid]}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gold-500 px-4 py-4 text-xl font-semibold text-black shadow-sm transition hover:bg-gold-400 focus-visible:ring-2 focus-visible:ring-gold-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? es.sale.submitting : es.sale.submit}
        </button>
      </form>

      <MySalesToday sales={mySales} />
      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

// --- Pieces -------------------------------------------------------------------------

function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string
  htmlFor?: string
  hint?: string
  error?: boolean
  children: ReactNode
}) {
  const Label = htmlFor ? 'label' : 'div'
  return (
    <div className={error ? 'rounded-xl ring-2 ring-red-400 ring-offset-4' : undefined}>
      <Label htmlFor={htmlFor} className="mb-2 block text-sm font-semibold tracking-wide text-stone-600 uppercase">
        {label}
        {hint && <span className="ml-2 font-normal tracking-normal text-stone-400 normal-case">{hint}</span>}
      </Label>
      {children}
    </div>
  )
}

function Choice({
  selected,
  onClick,
  tall,
  children,
}: {
  selected: boolean
  onClick: () => void
  tall?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-xl border-2 px-3 font-semibold transition focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:outline-none ${
        tall ? 'py-5 text-lg' : 'py-3'
      } ${
        selected
          ? 'border-gold-500 bg-stone-900 text-gold-300 shadow'
          : 'border-stone-200 bg-white text-stone-800 hover:border-gold-400'
      }`}
    >
      {children}
    </button>
  )
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-12 items-center justify-center rounded-full border-2 border-stone-300 bg-white text-2xl font-semibold hover:border-gold-500"
    >
      {children}
    </button>
  )
}

function MySalesToday({ sales }: { sales: Sale[] | null }) {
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
          {sales.map((s) => (
            <li key={s.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${s.voided ? 'opacity-50' : ''}`}>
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
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
