import { useState, type ReactNode } from 'react'
import { es, t, type Currency } from '../i18n/es'
import { formatMoney } from '../lib/format'
import { cashChange, parseDecimal } from '../lib/pricing'

/**
 * "Calcular vuelto": what the customer hands over (US$, C$ or both) and the change to
 * give back in C$. Only a help for the seller: nothing here is saved with the sale.
 */
export function ChangeCalculator({ total, currency, rate }: { total: number; currency: Currency; rate: number | null }) {
  const [usdText, setUsdText] = useState('')
  const [nioText, setNioText] = useState('')

  const usd = usdText.trim() ? parseDecimal(usdText) : 0
  const nio = nioText.trim() ? parseDecimal(nioText) : 0
  const typed = !!usdText.trim() || !!nioText.trim()
  const result = usd != null && nio != null ? cashChange(total, currency, { usd, nio }, rate) : null

  return (
    <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
      <div>
        <h2 className="font-semibold">{es.change.title}</h2>
        <p className="text-sm text-stone-600 tabular-nums">
          {es.change.toCharge}: <strong>{formatMoney(total, currency)}</strong>
          {result && rate != null && (
            <>
              {' = '}
              <strong>{currency === 'NIO' ? formatMoney(result.totalUsd!, 'USD') : formatMoney(result.totalNio, 'NIO')}</strong>
            </>
          )}
        </p>
        {rate != null && <p className="text-xs text-stone-500">{t(es.change.rate, { rate })}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <MoneyInput id="got-usd" label={es.change.gotUsd} symbol="US$" value={usdText} onChange={setUsdText} />
        <MoneyInput id="got-nio" label={es.change.gotNio} symbol="C$" value={nioText} onChange={setNioText} />
      </div>

      <div role="status">
        {!typed ? null : usd == null || nio == null ? (
          <Note>{es.change.invalid}</Note>
        ) : !result ? (
          <Note>{es.change.missingRate}</Note>
        ) : result.changeNio < 0 ? (
          <div className="rounded-lg bg-red-50 px-4 py-3 text-red-800">
            <div className="text-sm">{es.change.short}</div>
            <div className="text-2xl font-semibold tabular-nums">{formatMoney(-result.changeNio, 'NIO')}</div>
            {result.changeUsd != null && <div className="text-sm tabular-nums">{t(es.change.orUsd, { amount: formatMoney(-result.changeUsd, 'USD') })}</div>}
          </div>
        ) : (
          <div className="rounded-lg bg-emerald-50 px-4 py-3 text-emerald-900">
            <div className="text-sm">{result.changeNio === 0 ? es.change.exact : es.change.giveBack}</div>
            <div className="text-3xl font-semibold tabular-nums">{formatMoney(result.changeNio, 'NIO')}</div>
            {usd > 0 && rate != null && (
              <div className="text-sm tabular-nums">
                {t(es.change.received, { usd: formatMoney(usd, 'USD'), nio: formatMoney(result.receivedNio - nio, 'NIO') })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{children}</p>
}

function MoneyInput({
  id,
  label,
  symbol,
  value,
  onChange,
}: {
  id: string
  label: string
  symbol: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-stone-600">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <span className="text-stone-500">{symbol}</span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter here means "I'm done typing", not "register the sale".
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            }
          }}
          className="w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-right text-xl tabular-nums outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
        />
      </div>
    </div>
  )
}
