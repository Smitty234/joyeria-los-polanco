import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { es, t, type Currency, type Material, type PaymentMethod } from '../i18n/es'
import { SaleError, type Category, type Sale, type SaleItem, type SaleRefs, type SaleTicket } from '../lib/api'
import { formatMoney } from '../lib/format'
import { FIRST_SALE_DAY, formatLongDay, fromDateInput, toDateInput } from '../lib/periods'
import { applyPercent, cashChange, parseDecimal, PRICE_ADJUST_PERCENTS, readReceived, round2, suggestedAmount } from '../lib/pricing'
import { describeMaterial, formatPrice } from '../lib/tickets'
import { ChangeCalculator } from './ChangeCalculator'

const MATERIALS: Material[] = ['gold', 'silver', 'other']
const CURRENCIES: Currency[] = ['NIO', 'USD']
const PAYMENTS: PaymentMethod[] = ['cash', 'card']
const isMetal = (m: Material | null): m is 'gold' | 'silver' => m === 'gold' || m === 'silver'

type ValidationKey = keyof typeof es.saleValidation

/** An item already added to the sale, with what the list needs to show it. */
interface CartItem extends SaleItem {
  key: number
  label: string
  detail: string
  /** What was typed, so "Editar" fills the form exactly as it was (the % chip included). */
  draft: { gramsText: string; percent: number | null; manualAmount: string | null; gift: boolean }
}

/**
 * The sale fields: date, then the item (category → material → purity + grams → suggested
 * price + % chips or gift → quantity, name), then payment. "Nueva venta" can add more items
 * to the same sale and change them before saving; "Corregir venta" (`initial`) edits one item.
 * `onSave` gets the checked values; if it throws a SaleError the message is shown here.
 */
export function SaleForm({
  refs,
  initial,
  submitLabel,
  submittingLabel,
  extra,
  onSave,
}: {
  refs: SaleRefs
  initial?: Sale
  submitLabel: string
  submittingLabel: string
  /** Shown above the submit button (e.g. the reason for a correction). */
  extra?: ReactNode
  onSave: (items: SaleItem[], ticket: SaleTicket) => Promise<void>
}) {
  // --- The whole sale ---
  /** null = today, so a form left open past midnight still saves with the right day. */
  const [soldOn, setSoldOn] = useState<string | null>(initial ? toDateInput(new Date(initial.sold_at)) : null)
  const [today, setToday] = useState(() => toDateInput(new Date()))
  const [cart, setCart] = useState<CartItem[]>([])
  const [nextKey, setNextKey] = useState(1)
  /** The added item loaded in the form; `currency` is what to go back to if the edit is cancelled. */
  const [editing, setEditing] = useState<{ key: number; currency: Currency } | null>(null)
  const itemRef = useRef<HTMLDivElement>(null)
  const [gotUsd, setGotUsd] = useState('')
  const [gotNio, setGotNio] = useState('')
  // --- The item being typed ---
  const [categoryId, setCategoryId] = useState<number | null>(initial?.category_id ?? null)
  const [material, setMaterial] = useState<Material | null>(initial?.material ?? null)
  const [metalPriceId, setMetalPriceId] = useState<number | null>(initial?.metal_price_id ?? null)
  const [gramsText, setGramsText] = useState(initial?.grams != null ? String(initial.grams) : '')
  const [currency, setCurrency] = useState<Currency>(initial?.currency ?? 'NIO')
  const [percent, setPercent] = useState<number | null>(null)
  const [manualAmount, setManualAmount] = useState<string | null>(
    initial && initial.amount > 0 ? initial.amount.toFixed(2) : null,
  )
  const [gift, setGift] = useState(initial?.amount === 0)
  const [quantity, setQuantity] = useState(initial?.quantity ?? 1)
  const [productName, setProductName] = useState(initial?.product_name ?? '')
  const [payment, setPayment] = useState<PaymentMethod | null>(initial?.payment_method ?? null)
  const [invalid, setInvalid] = useState<ValidationKey | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // --- Derived values ---------------------------------------------------------
  const category = refs.categories.find((c) => c.id === categoryId) ?? null
  const metalPrices = isMetal(material) ? refs.prices.filter((p) => p.metal === material) : []
  const metalPrice = metalPrices.find((p) => p.id === metalPriceId) ?? null
  const grams = parseDecimal(gramsText, true)
  // A service (category without stock) may be gold or silver without a weight; then the purity isn't asked either.
  const gramsOptional = !!category && !category.tracks_stock
  const weighed = isMetal(material) && !(gramsOptional && !gramsText.trim())
  const suggested =
    isMetal(material) && metalPrice && grams ? suggestedAmount(grams, metalPrice.price_per_gram, currency, refs.rate) : null
  const amountText = manualAmount ?? (suggested != null ? applyPercent(suggested, percent ?? 0).toFixed(2) : '')
  const amount = gift ? 0 : parseDecimal(amountText)
  const others = cart.filter((i) => i.key !== editing?.key)
  const othersTotal = round2(others.reduce((a, i) => a + i.amount, 0))
  const total = round2(othersTotal + (category ? (amount ?? 0) : 0))
  const itemReady = !!category && !!material
  // Nothing to charge: no need to ask how it was paid.
  const onlyGifts = (cart.length > 0 || itemReady) && othersTotal === 0 && (!itemReady || gift)
  const asksCash = !initial && payment === 'cash' && total > 0
  const received = readReceived(gotUsd, gotNio)
  const change =
    asksCash && received.typed && received.usd != null && received.nio != null
      ? cashChange(total, currency, { usd: received.usd, nio: received.nio }, refs.rate)
      : null
  const soldDate = soldOn === null ? null : fromDateInput(soldOn)

  // --- Handlers ---------------------------------------------------------------
  function chooseCategory(c: Category) {
    setCategoryId(c.id)
    setInvalid(null)
    const next = c.materials.length === 1 ? c.materials[0] : material && c.materials.includes(material) ? material : null
    chooseMaterial(next)
  }

  /** Keeps the chosen purity if it is of this metal; otherwise the first one that already has a price. */
  function pickPurity(m: Material) {
    const ofMetal = refs.prices.filter((p) => p.metal === m)
    const first = ofMetal.find((p) => p.price_per_gram != null) ?? ofMetal[0]
    setMetalPriceId((cur) => (ofMetal.some((p) => p.id === cur) ? cur : (first?.id ?? null)))
  }

  function chooseMaterial(m: Material | null) {
    setMaterial(m)
    setInvalid(null)
    if (isMetal(m)) {
      pickPurity(m)
    } else {
      setMetalPriceId(null)
      setGramsText('')
      setPercent(null)
    }
  }

  function resetItem() {
    setEditing(null)
    setCategoryId(null)
    setMaterial(null)
    setMetalPriceId(null)
    setGramsText('')
    setPercent(null)
    setManualAmount(null)
    setGift(false)
    setQuantity(1)
    setProductName('')
    setInvalid(null)
  }

  function validateItem(): ValidationKey | null {
    if (!category) return 'category'
    if (!material) return 'material'
    if (weighed) {
      if (!metalPrice) return 'purity'
      if (!grams || grams <= 0) return 'grams'
    }
    if (!gift && (!amount || amount <= 0)) return 'price'
    return null
  }

  /** The item being typed. Only call it after validateItem() found no problem. */
  function currentItem(): SaleItem {
    return {
      categoryId: category!.id,
      material: material!,
      amount: amount!,
      quantity,
      productName,
      metalPriceId: weighed ? metalPriceId : null,
      grams: weighed ? grams : null,
    }
  }

  /** Puts the item being typed in the list: in its own place when it was being edited. False if it has a problem. */
  function storeItem(): boolean {
    const problem = validateItem()
    setInvalid(problem)
    if (problem) return false
    const item = currentItem()
    const stored: CartItem = {
      ...item,
      key: editing?.key ?? nextKey,
      label: category!.name + (item.quantity > 1 ? ` × ${item.quantity}` : ''),
      detail: [describeMaterial({ ...item, purity: (weighed && metalPrice?.purity) || null }), item.productName.trim()].filter(Boolean).join(' · '),
      draft: { gramsText, percent, manualAmount, gift },
    }
    if (editing) {
      setCart(cart.map((i) => (i.key === editing.key ? stored : i)))
    } else {
      setCart([...cart, stored])
      setNextKey(nextKey + 1)
    }
    return true
  }

  function addToCart() {
    if (!storeItem()) return
    resetItem()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function editItem(i: CartItem) {
    itemRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    if (editing?.key === i.key) return
    // Keep what is being typed; if it is incomplete, show what is missing instead of losing it.
    if (category && !storeItem()) return
    setEditing({ key: i.key, currency })
    setCategoryId(i.categoryId)
    setMaterial(i.material)
    setMetalPriceId(i.metalPriceId)
    setGramsText(i.draft.gramsText)
    setPercent(i.draft.percent)
    setManualAmount(i.draft.manualAmount)
    setGift(i.draft.gift)
    setQuantity(i.quantity)
    setProductName(i.productName)
    setInvalid(null)
  }

  /** Empties the form; an item being edited stays in the list as it was. */
  function discardItem() {
    if (editing) setCurrency(editing.currency)
    resetItem()
  }

  function removeItem(key: number) {
    setCart(cart.filter((x) => x.key !== key))
    if (editing?.key === key) resetItem()
  }

  function validate(): ValidationKey | null {
    if (soldOn !== null && (!soldDate || soldOn > toDateInput(new Date()) || soldOn < FIRST_SALE_DAY)) return 'date'
    // With items already added, an untouched item form is simply ignored.
    if (category || !cart.length) {
      const problem = validateItem()
      if (problem) return problem
    }
    if (!payment && !onlyGifts) return 'payment'
    if (asksCash && received.typed && (!change || change.receivedNio <= 0 || change.changeNio < 0)) return 'received'
    return null
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const problem = validate()
    setInvalid(problem)
    setSaveError(null)
    if (problem) return

    setSubmitting(true)
    try {
      const items: SaleItem[] = !category
        ? cart
        : editing
          ? cart.map((i) => (i.key === editing.key ? currentItem() : i))
          : [...cart, currentItem()]
      await onSave(items, {
        currency,
        paymentMethod: payment ?? 'cash',
        soldOn,
        cash: change && { receivedUsd: received.usd!, receivedNio: received.nio!, changeNio: change.changeNio, rate: refs.rate },
      })
      if (!initial) {
        resetItem()
        setCart([])
        setPayment(null)
        setGotUsd('')
        setGotNio('')
        setSoldOn(null) // the next sale starts on today again
      }
    } catch (err) {
      setSaveError(es.saleError[err instanceof SaleError ? err.key : 'unknown'])
    } finally {
      setSubmitting(false)
    }
  }

  const purityField = (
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
  )

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
        <Field label={es.sale.date} htmlFor="sold-on" error={invalid === 'date'}>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="sold-on"
              type="date"
              value={soldOn ?? today}
              min={FIRST_SALE_DAY}
              max={today}
              onFocus={() => setToday(toDateInput(new Date()))}
              onChange={(e) => {
                const now = toDateInput(new Date())
                setSoldOn(e.target.value === now && !initial ? null : e.target.value)
                setInvalid(null)
              }}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-lg outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
            />
            {!initial &&
              (soldOn === null ? (
                <span className="font-medium text-stone-500">{es.sale.dateToday}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSoldOn(null)
                    setInvalid(null)
                  }}
                  className="rounded-lg border border-stone-900 px-4 py-2 text-sm font-medium"
                >
                  {es.sale.backToToday}
                </button>
              ))}
          </div>
          {!initial && soldDate && (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
              📅 {t(es.sale.datePast, { date: formatLongDay(soldDate) })}
            </p>
          )}
        </Field>

        {cart.length > 0 && (
          <section className="rounded-xl border-2 border-gold-400 bg-white">
            <h2 className="border-b border-stone-100 px-4 py-3 font-semibold">
              {es.sale.cart} ({cart.length})
            </h2>
            <ul className="divide-y divide-stone-100">
              {cart.map((i) => {
                const isEditing = i.key === editing?.key
                return (
                  <li key={i.key} className={`px-4 py-3 ${isEditing ? 'bg-gold-200/40' : ''}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium">{i.label}</div>
                        <div className="truncate text-sm text-stone-500">{i.detail}</div>
                      </div>
                      <div className="shrink-0 font-semibold tabular-nums">
                        {isEditing ? <span className="text-sm text-gold-700">{es.sale.editingTag}</span> : formatPrice(i.amount, currency)}
                      </div>
                    </div>
                    <div className="mt-1 flex justify-end gap-1">
                      {!isEditing && (
                        <button
                          type="button"
                          aria-label={`${es.sale.editItem}: ${i.label}`}
                          onClick={() => editItem(i)}
                          className="rounded-md px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
                        >
                          {es.sale.editItem}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`${es.sale.removeItem}: ${i.label}`}
                        onClick={() => removeItem(i.key)}
                        className="rounded-md px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
                      >
                        {es.sale.removeItem}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {cart.length > 0 && (
          <div ref={itemRef} className="flex scroll-mt-4 items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">{editing ? es.sale.editingItem : es.sale.nextItem}</h2>
            {category && (
              <button type="button" onClick={discardItem} className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50">
                {editing ? es.sale.cancelEdit : es.sale.discardItem}
              </button>
            )}
          </div>
        )}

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
            {!gramsOptional && purityField}

            <Field label={es.sale.grams} htmlFor="grams" hint={gramsOptional ? es.sale.gramsOptional : es.sale.gramsHint} error={invalid === 'grams'}>
              <input
                id="grams"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={gramsText}
                onChange={(e) => {
                  setGramsText(e.target.value)
                  setInvalid(null)
                  if (material) pickPurity(material) // a service saved without grams has no purity yet
                }}
                className="w-40 rounded-lg border border-stone-300 bg-white px-4 py-3 text-right text-2xl tabular-nums outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
              />
            </Field>

            {/* Below the grams, so the field being typed in doesn't move. */}
            {gramsOptional && weighed && purityField}
          </>
        )}

        {category && material && (
          <>
            <button
              type="button"
              role="switch"
              aria-checked={gift}
              onClick={() => {
                setGift(!gift)
                setInvalid(null)
              }}
              className={`flex w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:outline-none ${
                gift ? 'border-gold-500 bg-gold-200/40' : 'border-stone-200 bg-white hover:border-gold-400'
              }`}
            >
              <span aria-hidden className="text-2xl">
                🎁
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{es.sale.gift}</span>
                <span className="block text-sm text-stone-500">{es.sale.giftHint}</span>
              </span>
              <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition ${gift ? 'bg-gold-500' : 'bg-stone-300'}`}>
                <span className={`size-5 rounded-full bg-white shadow transition ${gift ? 'translate-x-5' : ''}`} />
              </span>
            </button>

            {!gift &&
              (others.length > 0 ? (
                <p className="text-sm text-stone-500">
                  {es.sale.currency}: <strong>{es.currencyName[currency]}</strong>. {es.sale.currencyLocked}
                </p>
              ) : (
                <Field label={es.sale.currency}>
                  <div className="grid max-w-xs grid-cols-2 gap-2">
                    {CURRENCIES.map((c) => (
                      <Choice key={c} selected={currency === c} onClick={() => setCurrency(c)}>
                        {c === 'NIO' ? 'C$' : 'US$'}
                      </Choice>
                    ))}
                  </div>
                </Field>
              ))}

            {!gift && isMetal(material) && metalPrice && grams ? (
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

            {!gift && <Field label={es.sale.price} htmlFor="amount" error={invalid === 'price'}>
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
            </Field>}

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

            {!initial && (
              <button
                type="button"
                onClick={addToCart}
                className="w-full rounded-xl border-2 border-dashed border-stone-400 px-4 py-3 text-lg font-semibold text-stone-700 transition hover:border-gold-500 hover:text-stone-900"
              >
                {editing ? es.sale.saveItem : es.sale.addItem}
              </button>
            )}
          </>
        )}

        {(itemReady || cart.length > 0) && !onlyGifts && (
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
        )}

        {cart.length > 0 && (
          <div className="flex items-baseline justify-between rounded-xl bg-stone-900 px-4 py-3 text-gold-200">
            <span>{es.sale.itemsTotal}</span>
            <span className="text-2xl font-semibold tabular-nums">{formatMoney(total, currency)}</span>
          </div>
        )}

        {asksCash && (
          <div className={invalid === 'received' ? 'rounded-xl ring-2 ring-red-400 ring-offset-4' : undefined}>
            <ChangeCalculator
              total={total}
              currency={currency}
              rate={refs.rate}
              usdText={gotUsd}
              nioText={gotNio}
              onUsd={(v) => {
                setGotUsd(v)
                setInvalid(null)
              }}
              onNio={(v) => {
                setGotNio(v)
                setInvalid(null)
              }}
            />
          </div>
        )}

        {extra}

        {invalid && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 font-medium text-red-800">
            {es.saleValidation[invalid]}
          </p>
        )}

        {saveError && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 font-medium text-red-800">
            {saveError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-gold-500 px-4 py-4 text-xl font-semibold text-black shadow-sm transition hover:bg-gold-400 focus-visible:ring-2 focus-visible:ring-gold-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? submittingLabel : submitLabel}
        </button>
    </form>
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
