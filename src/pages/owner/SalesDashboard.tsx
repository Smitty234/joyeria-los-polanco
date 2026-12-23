import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { EditSaleDialog } from '../../components/EditSaleDialog'
import { Modal } from '../../components/Modal'
import { CashOutList } from '../../components/MySalesParts'
import { Toast } from '../../components/Toast'
import { useToast } from '../../components/useToast'
import { es, t, type Currency, type Material, type PaymentMethod } from '../../i18n/es'
import {
  fetchCashDrawer,
  fetchCashOuts,
  fetchProfiles,
  fetchSales,
  fetchSalesSummary,
  voidCashOut,
  voidSale,
  voidTicket,
  type CashOut,
  type DrawerCash,
  type OwnerSale,
  type SummaryRow,
  type UserRow,
} from '../../lib/api'
import { downloadCsv } from '../../lib/csv'
import { round2 } from '../../lib/pricing'
import { formatDate, formatDateTime, formatMoney, formatTime, formatTime24 } from '../../lib/format'
import {
  formatLongDay,
  fromDateInput,
  isCurrentPeriod,
  periodLabel,
  periodRange,
  PERIOD_KINDS,
  shiftPeriod,
  toDateInput,
  type PeriodKind,
} from '../../lib/periods'
import {
  cashNote,
  describeMaterial,
  formatPrice,
  groupTickets,
  isGift,
  isPastDate,
  piecesCount,
  salesCount,
  totalsOf,
} from '../../lib/tickets'

const CURRENCIES: Currency[] = ['NIO', 'USD']
const MATERIALS: Material[] = ['gold', 'silver', 'other']

// Payment colours (validated as a pair for CVD and contrast on white):
// cash = brand gold, card = blue. Labels always sit beside the swatches.
const PAYMENT_COLOR: Record<PaymentMethod, string> = { cash: '#ad8318', card: '#257de0' }
const BAR_COLOR = '#ad8318'

const gramsFormat = new Intl.NumberFormat('es-NI', { maximumFractionDigits: 2 })

interface Totals {
  total: number
  /** Sales with something paid (a sale with several items counts once). */
  count: number
  items: number
  gifts: number
  grams: number
  byPayment: Record<PaymentMethod, number>
}

const emptyTotals = (): Totals => ({ total: 0, count: 0, items: 0, gifts: 0, grams: 0, byPayment: { cash: 0, card: 0 } })

function add(t: Totals, r: SummaryRow) {
  t.total += r.total
  t.count += r.tickets
  t.items += r.items
  t.gifts += r.gift_items
  t.grams += r.grams
  t.byPayment[r.payment_method] += r.total
}

function totalsByCurrency(rows: SummaryRow[]): Record<Currency, Totals> {
  const out = { NIO: emptyTotals(), USD: emptyTotals() }
  for (const r of rows) add(out[r.currency], r)
  return out
}

/** Result of a load, tagged with the request key so stale data is never shown as current. */
interface Loaded<T> {
  key: string
  value?: T
  failed?: boolean
}

function useLoad<T>(key: string, load: () => Promise<T>): { value: T | undefined; loading: boolean; failed: boolean } {
  const [state, setState] = useState<Loaded<T> | null>(null)
  useEffect(() => {
    let cancelled = false
    load().then(
      (value) => !cancelled && setState({ key, value }),
      () => !cancelled && setState({ key, failed: true }),
    )
    return () => {
      cancelled = true
    }
    // `key` captures everything `load` depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const current = state?.key === key ? state : null
  return { value: current?.value ?? (state?.value as T | undefined), loading: !current, failed: !!current?.failed }
}

/** The current time, refreshed every minute (so "today" rolls over at midnight). */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/** Owner: "Caja de hoy", period summary by category × material × payment × currency, sales list. */
export default function SalesDashboard() {
  const [kind, setKind] = useState<PeriodKind>('day')
  const [anchor, setAnchor] = useState(() => new Date())
  const now = useNow()
  const [sellerId, setSellerId] = useState('')
  const [version, setVersion] = useState(0) // bumped after a void to reload everything
  const [voiding, setVoiding] = useState<OwnerSale | null>(null)
  const [editing, setEditing] = useState<OwnerSale | null>(null)
  const { toast, show, hide } = useToast()

  const { from, to } = periodRange(kind, anchor)
  const today = periodRange('day', now)
  const rangeKey = `${from.toISOString()}|${to.toISOString()}|${version}`

  const cash = useLoad(`${today.from.toISOString()}|${version}`, async () => {
    const [rows, drawer] = await Promise.all([fetchSalesSummary(today.from, today.to), fetchCashDrawer(today.from, today.to)])
    return { rows, drawer }
  })
  const summary = useLoad(rangeKey, () => fetchSalesSummary(from, to))
  const sales = useLoad(`${rangeKey}|${sellerId}`, () => fetchSales(from, to, sellerId || undefined))
  const users = useLoad('users', fetchProfiles)
  const cashOuts = useLoad(rangeKey, () => fetchCashOuts(from, to))
  const [voidingCashOut, setVoidingCashOut] = useState<CashOut | null>(null)

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <h1 className="text-2xl font-semibold">{es.nav.sales}</h1>

      <CashToday data={cash.value} failed={cash.failed} />

      <PeriodPicker kind={kind} anchor={anchor} now={now} onKind={setKind} onAnchor={setAnchor} />

      {summary.failed ? (
        <p className="text-red-700">{es.common.loadError}</p>
      ) : !summary.value ? (
        <p className="text-stone-500">{es.common.loading}</p>
      ) : (
        <div className={`space-y-6 transition-opacity ${summary.loading ? 'opacity-50' : ''}`}>
          <PeriodSummary rows={summary.value} />
        </div>
      )}

      <CashOuts items={cashOuts.value} loading={cashOuts.loading} failed={cashOuts.failed} showDate={kind !== 'day'} onVoid={setVoidingCashOut} />

      <SalesList
        sales={sales.value}
        loading={sales.loading}
        failed={sales.failed}
        users={users.value ?? []}
        sellerId={sellerId}
        onSeller={setSellerId}
        showDate={kind !== 'day'}
        fileLabel={toDateInput(from)}
        onVoid={setVoiding}
        onEdit={setEditing}
      />

      {editing && (
        <EditSaleDialog
          sale={editing}
          manager
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            setVersion((v) => v + 1)
            show(es.sale.editSaved)
          }}
        />
      )}

      {voiding && (
        <VoidDialog
          sale={voiding}
          ticketItems={(sales.value ?? []).filter((s) => s.ticket_id === voiding.ticket_id && !s.voided).length}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null)
            setVersion((v) => v + 1)
            show(es.dashboard.voided)
          }}
        />
      )}
      {voidingCashOut && (
        <VoidCashOutDialog
          item={voidingCashOut}
          onClose={() => setVoidingCashOut(null)}
          onDone={() => {
            setVoidingCashOut(null)
            setVersion((v) => v + 1)
            show(es.cashOut.voided)
          }}
        />
      )}
      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

// --- Caja de hoy -------------------------------------------------------------------------

function CashToday({
  data,
  failed,
}: {
  data: { rows: SummaryRow[]; drawer: Record<Currency, DrawerCash> } | undefined
  failed: boolean
}) {
  const totals = data ? totalsByCurrency(data.rows) : null
  const drawer = data?.drawer
  // Dollars received for C$ sales, or taken out, show the US$ box even without sales in US$.
  const shown = CURRENCIES.filter(
    (c) => c === 'NIO' || (totals?.[c].count ?? 0) > 0 || (drawer?.[c].exchange ?? 0) !== 0 || (drawer?.[c].cashOut ?? 0) > 0,
  )

  return (
    <section className="rounded-2xl bg-stone-900 p-5 text-white shadow-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-xl text-gold-300">{es.dashboard.cashToday}</h2>
        <p className="text-sm text-stone-400">{es.dashboard.cashTodayHint}</p>
      </div>
      {failed ? (
        <p className="mt-3 text-red-300">{es.common.loadError}</p>
      ) : !totals || !drawer ? (
        <p className="mt-3 text-stone-400">{es.common.loading}</p>
      ) : (
        <div className={`mt-4 grid gap-4 ${shown.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {shown.map((c) => {
            const x = totals[c]
            const { sales, exchange, cashOut } = drawer[c]
            const inDrawer = round2(sales + exchange - cashOut)
            return (
              <div key={c} className="rounded-xl bg-white/5 p-4">
                <div className="text-sm text-stone-400">{es.dashboard.inDrawer}</div>
                <div className="text-4xl font-semibold text-gold-200">{formatMoney(inDrawer, c)}</div>
                {(exchange !== 0 || cashOut > 0) && (
                  <p className="mt-1 text-sm text-stone-300 tabular-nums">
                    {es.dashboard.cashSales} {formatMoney(sales, c)}
                    {exchange !== 0 && ` ${exchange > 0 ? '+' : '−'} ${es.dashboard.exchange} ${formatMoney(Math.abs(exchange), c)}`}
                    {cashOut > 0 && ` − ${es.dashboard.cashOuts} ${formatMoney(cashOut, c)}`}
                  </p>
                )}
                {inDrawer < 0 && <p className="mt-1 text-sm text-amber-200">{es.dashboard.drawerNegative}</p>}
                <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="text-stone-400">{es.payment.card}</dt>
                    <dd className="font-medium">{formatMoney(x.byPayment.card, c)}</dd>
                  </div>
                  <div>
                    <dt className="text-stone-400">{es.dashboard.total}</dt>
                    <dd className="font-medium">{formatMoney(x.total, c)}</dd>
                  </div>
                  <div>
                    <dt className="text-stone-400">{es.dashboard.count}</dt>
                    <dd className="font-medium">{x.count}</dd>
                  </div>
                </dl>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

// --- Cash outs ---------------------------------------------------------------------------

/** "Salidas de caja" of the chosen period: who took cash, for what, and the total per currency. */
function CashOuts({
  items,
  loading,
  failed,
  showDate,
  onVoid,
}: {
  items: CashOut[] | undefined
  loading: boolean
  failed: boolean
  showDate: boolean
  onVoid: (c: CashOut) => void
}) {
  const totals = CURRENCIES.map((c) => ({
    currency: c,
    total: round2((items ?? []).filter((x) => !x.voided && x.currency === c).reduce((a, x) => a + x.amount, 0)),
  })).filter((x) => x.total > 0)
  return (
    <section className="rounded-xl border border-stone-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-stone-100 px-4 py-3">
        <h2 className="text-lg font-semibold">{es.cashOut.plural}</h2>
        <span className="font-semibold text-red-700 tabular-nums">{totals.map((x) => formatMoney(-x.total, x.currency)).join('  ')}</span>
      </div>
      {failed ? (
        <p className="p-4 text-red-700">{es.common.loadError}</p>
      ) : !items ? (
        <p className="p-4 text-stone-500">{es.common.loading}</p>
      ) : items.length === 0 ? (
        <p className="p-4 text-center text-stone-500">{es.cashOut.none}</p>
      ) : (
        <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`}>
          <CashOutList items={items} showPerson showDate={showDate} onVoid={onVoid} />
        </div>
      )}
    </section>
  )
}

function VoidCashOutDialog({ item, onClose, onDone }: { item: CashOut; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function confirm() {
    setBusy(true)
    setError(false)
    try {
      await voidCashOut(item.id)
      onDone()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <Modal title={es.cashOut.voidTitle} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-lg bg-stone-100 p-3">
          <div className="font-semibold wrap-break-word">{item.note}</div>
          <div className="text-sm text-stone-600">
            {formatDateTime(item.created_at)} · {formatMoney(-item.amount, item.currency)}
          </div>
        </div>
        <p className="text-sm text-stone-600">{es.cashOut.voidHelp}</p>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {es.cashOut.voidError}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void confirm()}
          className="w-full rounded-xl bg-red-700 px-6 py-3 font-semibold text-white hover:bg-red-800 disabled:opacity-60"
        >
          {es.dashboard.voidConfirm}
        </button>
      </div>
    </Modal>
  )
}

// --- Period picker -------------------------------------------------------------------------

function PeriodPicker({
  kind,
  anchor,
  now,
  onKind,
  onAnchor,
}: {
  kind: PeriodKind
  anchor: Date
  now: Date
  onKind: (k: PeriodKind) => void
  onAnchor: (d: Date) => void
}) {
  const current = isCurrentPeriod(kind, anchor, now)
  const navBtn = 'flex size-11 shrink-0 items-center justify-center rounded-lg border border-stone-300 bg-white pb-1 text-3xl leading-none hover:border-gold-500 disabled:opacity-30'
  return (
    <section className="space-y-3">
      <div className="flex gap-1 rounded-xl bg-stone-200/70 p-1" role="group">
        {PERIOD_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => onKind(k)}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${
              k === kind ? 'bg-stone-900 text-gold-300 shadow' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {es.dashboard.period[k]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={es.dashboard.previous} onClick={() => onAnchor(shiftPeriod(kind, anchor, -1))} className={navBtn}>
          ‹
        </button>
        <div className="min-w-0 flex-1 text-center font-semibold first-letter:uppercase">{periodLabel(kind, anchor)}</div>
        <button
          type="button"
          aria-label={es.dashboard.next}
          disabled={current}
          onClick={() => onAnchor(shiftPeriod(kind, anchor, 1))}
          className={navBtn}
        >
          ›
        </button>
      </div>
      <div className="flex items-center justify-center gap-3">
        {!current && (
          <button type="button" onClick={() => onAnchor(now)} className="rounded-lg border border-stone-900 px-4 py-1.5 text-sm font-medium">
            {es.dashboard.today}
          </button>
        )}
        <label className="flex items-center gap-2 text-sm text-stone-600">
          {es.dashboard.pickDate}
          <input
            type="date"
            value={toDateInput(anchor)}
            max={toDateInput(now)}
            onChange={(e) => {
              const d = fromDateInput(e.target.value)
              if (d) onAnchor(d)
            }}
            className="rounded-lg border border-stone-300 bg-white px-2 py-1.5"
          />
        </label>
      </div>
    </section>
  )
}

// --- Period summary ------------------------------------------------------------------------

function PeriodSummary({ rows }: { rows: SummaryRow[] }) {
  const totals = totalsByCurrency(rows)
  const present = CURRENCIES.filter((c) => totals[c].items > 0)
  const [picked, setPicked] = useState<Currency>('NIO')
  const currency = present.includes(picked) ? picked : (present[0] ?? 'NIO')

  const byCategory = (() => {
    const map = new Map<number, { name: string; totals: Totals; byMaterial: Record<Material, Totals> }>()
    for (const r of rows) {
      if (r.currency !== currency) continue
      let e = map.get(r.category_id)
      if (!e) {
        e = { name: r.category_name, totals: emptyTotals(), byMaterial: { gold: emptyTotals(), silver: emptyTotals(), other: emptyTotals() } }
        map.set(r.category_id, e)
      }
      add(e.totals, r)
      add(e.byMaterial[r.material], r)
    }
    return [...map.values()].sort((a, b) => b.totals.total - a.totals.total)
  })()

  const byMaterial: Record<Material, Totals> = { gold: emptyTotals(), silver: emptyTotals(), other: emptyTotals() }
  for (const r of rows) if (r.currency === currency) add(byMaterial[r.material], r)

  if (present.length === 0) return <p className="rounded-xl bg-white p-6 text-center text-stone-500 shadow-sm">{es.dashboard.noSales}</p>

  return (
    <>
      <div className={`grid gap-4 ${present.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {present.map((c) => (
          <CurrencyCard key={c} currency={c} totals={totals[c]} />
        ))}
      </div>

      {present.length > 1 && (
        <div className="flex items-center gap-3">
          <span className="text-sm text-stone-600">{es.dashboard.currency}</span>
          <div className="flex overflow-hidden rounded-lg border border-stone-300">
            {present.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === currency}
                onClick={() => setPicked(c)}
                className={`px-4 py-1.5 text-sm font-semibold ${c === currency ? 'bg-stone-900 text-gold-300' : 'bg-white text-stone-700'}`}
              >
                {es.currencyName[c]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={es.dashboard.byCategory}>
          <MeterList
            currency={currency}
            rows={byCategory.map((c) => ({
              key: c.name,
              label: c.name,
              totals: c.totals,
              detail: MATERIALS.filter((m) => c.byMaterial[m].items > 0)
                .map((m) => `${es.material[m]} ${formatMoney(c.byMaterial[m].total, currency)}`)
                .join(' · '),
            }))}
          />
        </Card>
        <Card title={es.dashboard.byMaterial}>
          <MeterList
            currency={currency}
            rows={MATERIALS.filter((m) => byMaterial[m].items > 0).map((m) => ({
              key: m,
              label: es.material[m],
              totals: byMaterial[m],
              detail: m === 'other' ? '' : `${gramsFormat.format(byMaterial[m].grams)} g`,
            }))}
          />
        </Card>
      </div>
    </>
  )
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function CurrencyCard({ currency, totals }: { currency: Currency; totals: Totals }) {
  const cashShare = totals.total > 0 ? totals.byPayment.cash / totals.total : 0
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="text-sm text-stone-500">{es.currencyName[currency]}</div>
      <div className="text-3xl font-semibold">{formatMoney(totals.total, currency)}</div>
      <div className="mt-1 text-sm text-stone-500">
        {salesCount(totals.count)} · {piecesCount(totals.items)}
        {totals.gifts > 0 && ` · 🎁 ${t(es.dashboard.giftsCount, { n: totals.gifts })}`}
      </div>
      {/* Thin segmented bar: the figures beside it carry the values. */}
      <div
        className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={`${es.payment.cash} ${formatMoney(totals.byPayment.cash, currency)}, ${es.payment.card} ${formatMoney(totals.byPayment.card, currency)}`}
      >
        {cashShare > 0 && <div className="rounded-full" style={{ flexGrow: cashShare, background: PAYMENT_COLOR.cash }} />}
        {totals.total > 0 && cashShare < 1 && <div className="rounded-full" style={{ flexGrow: 1 - cashShare, background: PAYMENT_COLOR.card }} />}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        {(['cash', 'card'] as const).map((p) => (
          <div key={p}>
            <dt className="flex items-center gap-1.5 text-stone-500">
              <span className="inline-block size-2.5 rounded-full" style={{ background: PAYMENT_COLOR[p] }} />
              {es.payment[p]}
            </dt>
            <dd className="font-medium tabular-nums">{formatMoney(totals.byPayment[p], currency)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Ranked bars, one hue: name and figure on each row, so no legend or tooltip is needed. */
function MeterList({
  currency,
  rows,
}: {
  currency: Currency
  rows: { key: string; label: string; totals: Totals; detail: string }[]
}) {
  const max = Math.max(...rows.map((r) => r.totals.total), 0)
  const sum = rows.reduce((s, r) => s + r.totals.total, 0)
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const share = sum > 0 ? Math.round((r.totals.total / sum) * 100) : 0
        return (
          <li key={r.key} title={`${r.label}: ${formatMoney(r.totals.total, currency)} (${share} %)`}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium">{r.label}</span>
              <span className="shrink-0 font-semibold tabular-nums">{formatMoney(r.totals.total, currency)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-stone-100">
              <div
                className="h-2 rounded-full"
                style={{ width: `${r.totals.total > 0 ? Math.max(1, (r.totals.total / max) * 100) : 0}%`, background: BAR_COLOR }}
              />
            </div>
            <div className="mt-0.5 flex justify-between gap-3 text-xs text-stone-500">
              <span className="truncate">{r.detail}</span>
              <span className="shrink-0">
                {piecesCount(r.totals.items)} · {share} %
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// --- Sales list -------------------------------------------------------------------------------

function SalesList({
  sales,
  loading,
  failed,
  users,
  sellerId,
  onSeller,
  showDate,
  fileLabel,
  onVoid,
  onEdit,
}: {
  sales: OwnerSale[] | undefined
  loading: boolean
  failed: boolean
  users: UserRow[]
  sellerId: string
  onSeller: (id: string) => void
  showDate: boolean
  fileLabel: string
  onVoid: (s: OwnerSale) => void
  onEdit: (s: OwnerSale) => void
}) {
  function exportCsv() {
    if (!sales) return
    const c = es.csv
    // Items of the same sale share the number of its first item.
    const ticketNumber = new Map(groupTickets(sales).map((items) => [items[0].ticket_id, Math.min(...items.map((s) => s.id))]))
    downloadCsv(`${c.fileName}-${fileLabel}.csv`, [
      [c.ticket, c.date, c.time, c.registered, c.seller, c.category, c.material, c.purity, c.grams, c.quantity, c.product, c.currency, c.amount, c.gift, c.suggested, c.payment, c.voided, c.voidReason],
      ...sales.map((s) => [
        ticketNumber.get(s.ticket_id),
        toDateInput(new Date(s.sold_at)),
        isPastDate(s) ? '' : formatTime24(s.sold_at),
        toDateInput(new Date(s.created_at)),
        s.seller?.full_name || s.seller?.username || '',
        s.categories?.name ?? '',
        es.material[s.material],
        s.purity,
        s.grams,
        s.quantity,
        s.product_name,
        s.currency,
        s.amount.toFixed(2),
        isGift(s) ? c.yes : c.no,
        s.suggested_amount?.toFixed(2),
        es.payment[s.payment_method],
        s.voided ? c.yes : c.no,
        s.void_reason,
      ]),
    ])
  }

  return (
    <section className="rounded-xl border border-stone-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 p-4">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold">{es.dashboard.salesList}</h2>
          {sales && <ListTotals items={sales} />}
        </div>
        <select
          aria-label={es.dashboard.seller}
          value={sellerId}
          onChange={(e) => onSeller(e.target.value)}
          className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">{es.dashboard.allSellers}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name || u.username}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!sales?.length}
          onClick={exportCsv}
          className="rounded-lg border border-stone-900 px-3 py-2 text-sm font-medium hover:bg-stone-900 hover:text-gold-300 disabled:opacity-40"
        >
          {es.dashboard.exportCsv}
        </button>
      </div>

      {failed ? (
        <p className="p-4 text-red-700">{es.common.loadError}</p>
      ) : !sales ? (
        <p className="p-4 text-stone-500">{es.common.loading}</p>
      ) : sales.length === 0 ? (
        <p className="p-6 text-center text-stone-500">{es.dashboard.noSales}</p>
      ) : (
        <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`}>
          {byDay(sales).map(([day, items]) => (
            <section key={day}>
              {showDate && (
                <header className="flex flex-wrap items-baseline justify-between gap-x-3 border-y border-stone-100 bg-stone-50 px-4 py-2 text-sm">
                  <h3 className="font-semibold first-letter:uppercase">{formatLongDay(new Date(items[0].sold_at))}</h3>
                  <ListTotals items={items} />
                </header>
              )}
              <ul className="divide-y divide-stone-100">
                {groupTickets(items).map((ticket) => (
                  <li key={ticket[0].ticket_id} className={ticket.length > 1 ? 'border-l-4 border-l-gold-400' : ''}>
                    {ticket.length > 1 && (
                      <div className="flex justify-between gap-3 px-4 pt-2 text-sm font-semibold text-stone-600">
                        <span>{t(es.sale.ticketOf, { n: ticket.length })}</span>
                        <span className="tabular-nums">
                          {totalsOf(ticket)
                            .map((x) => formatMoney(x.total, x.currency))
                            .join(' + ')}
                        </span>
                      </div>
                    )}
                    {ticket.map((s) => (
                      <SaleLine key={s.id} sale={s} onVoid={onVoid} onEdit={onEdit} />
                    ))}
                    {cashNote(ticket) && <p className="px-4 pb-3 text-xs text-stone-500 tabular-nums">💵 {cashNote(ticket)}</p>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  )
}

/** Items per Managua day, newest day first (the list comes sorted). */
function byDay(sales: OwnerSale[]): [string, OwnerSale[]][] {
  const map = new Map<string, OwnerSale[]>()
  for (const s of sales) {
    const day = toDateInput(new Date(s.sold_at))
    const items = map.get(day)
    if (items) items.push(s)
    else map.set(day, [s])
  }
  return [...map]
}

/** "3 ventas · C$ 1,250.00 + US$ 45.00" */
function ListTotals({ items }: { items: OwnerSale[] }) {
  const totals = totalsOf(items)
  if (!totals.length) return null
  // A sale corrected to mix currencies still counts once.
  const count = new Set(items.filter((s) => !s.voided && !isGift(s)).map((s) => s.ticket_id)).size
  return (
    <span className="text-sm text-stone-600">
      {salesCount(count)} ·{' '}
      <span className="font-semibold text-stone-900 tabular-nums">{totals.map((x) => formatMoney(x.total, x.currency)).join(' + ')}</span>
    </span>
  )
}

function SaleLine({ sale: s, onVoid, onEdit }: { sale: OwnerSale; onVoid: (s: OwnerSale) => void; onEdit: (s: OwnerSale) => void }) {
  return (
    <div className={`flex items-start gap-3 px-4 py-3 ${s.voided ? 'bg-stone-50 text-stone-400' : ''}`}>
      <div className="min-w-0 flex-1">
        <div className={`font-medium ${s.voided ? 'line-through' : ''}`}>
          {s.categories?.name} · {describeMaterial(s)}
          {s.quantity > 1 && ` · ×${s.quantity}`}
        </div>
        <div className="text-sm text-stone-500">
          {isPastDate(s) ? `📅 ${t(es.sale.registeredOn, { date: formatDateTime(s.created_at) })}` : formatTime(s.sold_at)} ·{' '}
          {s.seller?.full_name || s.seller?.username}
          {s.product_name && ` · ${s.product_name}`}
        </div>
        {s.edited_at && !s.voided && <div className="mt-1 text-xs font-semibold text-emerald-800">✓ {es.dashboard.editedTag}</div>}
        {s.voided && (
          <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-red-700">
            {es.dashboard.voidedTag}
            {s.void_reason && <span className="font-normal normal-case tracking-normal"> · {s.void_reason}</span>}
          </div>
        )}
      </div>
      <div className="shrink-0 text-right">
        <div className={`font-semibold tabular-nums ${s.voided ? 'line-through' : 'text-stone-900'}`}>{formatPrice(s.amount, s.currency)}</div>
        <div className="text-xs text-stone-500">{isGift(s) ? '🎁' : es.payment[s.payment_method]}</div>
        {!s.voided && (
          <div className="mt-1 flex justify-end gap-1">
            <button type="button" onClick={() => onEdit(s)} className="rounded-md px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100">
              {es.dashboard.edit}
            </button>
            <button type="button" onClick={() => onVoid(s)} className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50">
              {es.dashboard.void}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function VoidDialog({
  sale,
  ticketItems,
  onClose,
  onDone,
}: {
  sale: OwnerSale
  /** Items of the same sale that aren't voided yet. */
  ticketItems: number
  onClose: () => void
  onDone: () => void
}) {
  const [whole, setWhole] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(false)
    try {
      await (whole ? voidTicket(sale.ticket_id, reason.trim()) : voidSale(sale.id, reason.trim()))
      onDone()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <Modal title={es.dashboard.voidTitle} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="rounded-lg bg-stone-100 p-3">
          <div className="font-semibold">
            {sale.categories?.name} · {es.material[sale.material]} {sale.purity ?? ''}
          </div>
          <div className="text-sm text-stone-600">
            {formatDate(sale.sold_at)} · {formatPrice(sale.amount, sale.currency)}
          </div>
        </div>
        {ticketItems > 1 && (
          <div className="space-y-2">
            {[false, true].map((w) => (
              <label key={String(w)} className="flex items-center gap-3 rounded-lg border border-stone-200 px-3 py-2.5">
                <input type="radio" name="void-scope" checked={whole === w} onChange={() => setWhole(w)} className="size-5 accent-gold-600" />
                {w ? es.dashboard.voidWholeTicket : es.dashboard.voidOnlyItem}
              </label>
            ))}
          </div>
        )}
        <p className="text-sm text-stone-600">{es.dashboard.voidHelp}</p>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.dashboard.voidReason}</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-stone-300 px-3 py-2.5 outline-none focus:border-gold-500"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {es.dashboard.voidError}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-red-700 px-6 py-3 font-semibold text-white hover:bg-red-800 disabled:opacity-60"
        >
          {es.dashboard.voidConfirm}
        </button>
      </form>
    </Modal>
  )
}
