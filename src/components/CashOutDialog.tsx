import { useState, type FormEvent } from 'react'
import { es, type Currency } from '../i18n/es'
import { recordCashOut } from '../lib/api'
import { parseDecimal, round2 } from '../lib/pricing'
import { Modal } from './Modal'

const CURRENCIES: Currency[] = ['NIO', 'USD']

/** "Salida de caja": cash taken from the drawer for water, snacks… with a note for the owner. */
export function CashOutDialog({ onClose, onDone }: { onClose: () => void; onDone: (amount: number, currency: Currency) => void }) {
  const [amountText, setAmountText] = useState('')
  const [currency, setCurrency] = useState<Currency>('NIO')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    // The minus sign is already shown; accept it if someone types it too.
    const amount = round2(parseDecimal(amountText.trim().replace(/^[-−]/, '')) ?? 0)
    if (amount <= 0) return setError(es.cashOut.needAmount)
    if (!note.trim()) return setError(es.cashOut.needNote)
    setBusy(true)
    setError(null)
    try {
      await recordCashOut(amount, currency, note.trim())
      onDone(amount, currency)
    } catch {
      setError(es.cashOut.error)
      setBusy(false)
    }
  }

  return (
    <Modal title={es.cashOut.title} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <p className="text-sm text-stone-600">{es.cashOut.help}</p>

        <div className="grid grid-cols-2 gap-2">
          {CURRENCIES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={c === currency}
              onClick={() => setCurrency(c)}
              className={`rounded-lg border-2 px-3 py-2.5 font-semibold ${
                c === currency ? 'border-gold-500 bg-stone-900 text-gold-300' : 'border-stone-200 bg-white hover:border-gold-400'
              }`}
            >
              {c === 'NIO' ? 'C$' : 'US$'}
            </button>
          ))}
        </div>

        <div>
          <label htmlFor="cash-out-amount" className="mb-1 block text-sm font-medium text-stone-600">
            {es.cashOut.amount}
          </label>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-semibold text-red-700">−</span>
            <input
              id="cash-out-amount"
              data-autofocus
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amountText}
              onChange={(e) => {
                setAmountText(e.target.value)
                setError(null)
              }}
              className="w-full min-w-0 rounded-lg border border-stone-300 px-3 py-2.5 text-right text-2xl tabular-nums outline-none focus:border-gold-500"
            />
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.cashOut.note}</span>
          <input
            value={note}
            maxLength={200}
            autoComplete="off"
            placeholder={es.cashOut.notePlaceholder}
            onChange={(e) => {
              setNote(e.target.value)
              setError(null)
            }}
            className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-lg outline-none focus:border-gold-500"
          />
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
          {busy ? es.cashOut.saving : es.cashOut.save}
        </button>
      </form>
    </Modal>
  )
}
