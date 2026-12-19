import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useOutletContext } from 'react-router'
import type { LayoutContext } from '../../components/AppLayout'
import { Modal } from '../../components/Modal'
import { ResetPasswordDialog } from '../../components/ResetPasswordDialog'
import { Toast } from '../../components/Toast'
import { useToast } from '../../components/useToast'
import { es, t } from '../../i18n/es'
import {
  dismissPasswordRequest,
  fetchPasswordRequests,
  fetchPendingEdits,
  reviewSaleEdit,
  type PasswordRequest,
  type PendingEdit,
} from '../../lib/api'
import { formatDate, formatDateTime } from '../../lib/format'
import { formatPrice } from '../../lib/tickets'

const gramsFormat = new Intl.NumberFormat('es-NI', { maximumFractionDigits: 2 })

interface Data {
  edits: PendingEdit[]
  passwords: PasswordRequest[]
}

/** Owner/developer: sale corrections waiting for approval and forgotten-password requests. */
export default function Notices() {
  const { refreshNotices } = useOutletContext<LayoutContext>()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [rejecting, setRejecting] = useState<PendingEdit | null>(null)
  const [resetFor, setResetFor] = useState<PasswordRequest | null>(null)
  const { toast, show, hide } = useToast()

  const load = useCallback(
    () => Promise.all([fetchPendingEdits(), fetchPasswordRequests()]).then(([edits, passwords]) => ({ edits, passwords })),
    [],
  )

  useEffect(() => {
    let cancelled = false
    load().then(
      (d) => !cancelled && setData(d),
      () => !cancelled && setFailed(true),
    )
    return () => {
      cancelled = true
    }
  }, [load])

  async function reload() {
    setData(await load().catch(() => data))
    refreshNotices()
  }

  async function act(id: number, action: () => Promise<void>, done: string) {
    setBusyId(id)
    try {
      await action()
      show(done)
    } catch {
      show(es.notices.error, 'error')
    } finally {
      setBusyId(null)
      await reload()
    }
  }

  if (failed) return <p className="text-red-700">{es.common.loadError}</p>

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-16">
      <div>
        <h1 className="text-2xl font-semibold">{es.notices.title}</h1>
        <p className="text-sm text-stone-500">{es.notices.intro}</p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          {es.notices.editsTitle}
          {data && data.edits.length > 0 && <Count n={data.edits.length} />}
        </h2>
        {!data ? (
          <p className="text-stone-500">{es.common.loading}</p>
        ) : data.edits.length === 0 ? (
          <Empty>{es.notices.noEdits}</Empty>
        ) : (
          data.edits.map((r) => (
            <EditCard
              key={r.id}
              request={r}
              busy={busyId === r.id}
              onApprove={() => void act(r.id, () => reviewSaleEdit(r.id, true, ''), es.notices.approved)}
              onReject={() => setRejecting(r)}
            />
          ))
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          {es.notices.passwordsTitle}
          {data && data.passwords.length > 0 && <Count n={data.passwords.length} />}
        </h2>
        {!data ? (
          <p className="text-stone-500">{es.common.loading}</p>
        ) : data.passwords.length === 0 ? (
          <Empty>{es.notices.noPasswords}</Empty>
        ) : (
          <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white shadow-sm">
            {data.passwords.map((p) => {
              const name = p.profile?.full_name || p.profile?.username || ''
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">🔑 {t(es.notices.passwordAsk, { name })}</div>
                    <div className="text-sm text-stone-500">
                      {p.profile?.username} · {p.profile ? es.roles[p.profile.role] : ''} · {formatDateTime(p.created_at)}
                    </div>
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setResetFor(p)}
                      className="rounded-lg bg-gold-500 px-3 py-1.5 text-sm font-semibold text-black hover:bg-gold-400"
                    >
                      {es.notices.setPassword}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => void act(p.id, () => dismissPasswordRequest(p.id), es.notices.dismissed)}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:border-stone-500 disabled:opacity-50"
                    >
                      {es.notices.dismiss}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {rejecting && (
        <RejectDialog
          onClose={() => setRejecting(null)}
          onConfirm={async (note) => {
            await reviewSaleEdit(rejecting.id, false, note)
            setRejecting(null)
            show(es.notices.rejected)
            await reload()
          }}
        />
      )}

      {resetFor?.profile && (
        <ResetPasswordDialog
          user={{ id: resetFor.user_id, username: resetFor.profile.username, full_name: resetFor.profile.full_name }}
          onClose={() => setResetFor(null)}
          onDone={async () => {
            setResetFor(null)
            show(es.users.passwordChanged)
            await reload()
          }}
        />
      )}

      <Toast toast={toast} onHide={hide} />
    </div>
  )
}

function Count({ n }: { n: number }) {
  return <span className="ml-2 rounded-full bg-gold-400 px-2 py-0.5 align-middle text-xs font-bold text-black tabular-nums">{n}</span>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-stone-300 px-4 py-6 text-center text-stone-500">{children}</p>
}

/** One correction: who asked, why, and the changed fields side by side. */
function EditCard({
  request: r,
  busy,
  onApprove,
  onReject,
}: {
  request: PendingEdit
  busy: boolean
  onApprove: () => void
  onReject: () => void
}) {
  const s = r.sale
  const f = es.notices.fields
  const metal = (m: PendingEdit['material'], purity: string | null) => `${es.material[m]}${purity ? ` ${purity}` : ''}`
  const grams = (g: number | null) => (g == null ? '—' : `${gramsFormat.format(g)} g`)
  const rows: [string, string, string][] = [
    [f.date, formatDate(s.sold_at), formatDate(r.sold_at ?? s.sold_at)],
    [f.category, s.categories?.name ?? '', r.category?.name ?? ''],
    [f.material, metal(s.material, s.purity), metal(r.material, r.purity)],
    [f.grams, grams(s.grams), grams(r.grams)],
    [f.quantity, String(s.quantity), String(r.quantity)],
    [f.product, s.product_name || '—', r.product_name || '—'],
    [f.amount, formatPrice(s.amount, s.currency), formatPrice(r.amount, r.currency)],
    [f.payment, es.payment[s.payment_method], es.payment[r.payment_method]],
  ]
  const changed = rows.filter(([, a, b]) => a !== b)
  const shown = changed.length ? changed : rows

  return (
    <article className="space-y-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div>
        <div className="font-semibold">
          ✏️ {t(es.notices.requestedBy, { name: r.requester?.full_name || r.requester?.username || '' })}
        </div>
        <div className="text-sm text-stone-500">
          {t(es.notices.saleOf, { date: formatDate(s.sold_at) })} · {formatDateTime(r.created_at)}
        </div>
      </div>
      {r.reason && (
        <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm">
          <span className="font-semibold">{es.notices.reason}:</span> {r.reason}
        </p>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs tracking-wide text-stone-500 uppercase">
            <th className="py-1 pr-2 font-semibold">{es.notices.field}</th>
            <th className="py-1 pr-2 font-semibold">{es.notices.before}</th>
            <th className="py-1 font-semibold">{es.notices.after}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {shown.map(([label, before, after]) => (
            <tr key={label}>
              <td className="py-1.5 pr-2 text-stone-500">{label}</td>
              <td className="py-1.5 pr-2 text-stone-500 line-through decoration-stone-300">{before}</td>
              <td className="py-1.5 font-semibold">{after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onApprove}
          className="flex-1 rounded-lg bg-gold-500 px-4 py-2.5 font-semibold text-black hover:bg-gold-400 disabled:opacity-50 sm:flex-none"
        >
          {es.notices.approve}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onReject}
          className="flex-1 rounded-lg border border-red-200 px-4 py-2.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 sm:flex-none"
        >
          {es.notices.reject}
        </button>
      </div>
    </article>
  )
}

function RejectDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(false)
    try {
      await onConfirm(note.trim())
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <Modal title={es.notices.rejectTitle} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.notices.rejectNote}</span>
          <input
            data-autofocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-stone-300 px-3 py-2.5 outline-none focus:border-gold-500"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {es.notices.error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-red-700 px-6 py-3 font-semibold text-white hover:bg-red-800 disabled:opacity-60"
        >
          {es.notices.reject}
        </button>
      </form>
    </Modal>
  )
}
