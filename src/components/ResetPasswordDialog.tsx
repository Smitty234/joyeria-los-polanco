import { useState, type FormEvent } from 'react'
import { es } from '../i18n/es'
import { manageUser, UserAdminError } from '../lib/api'
import { Modal } from './Modal'

const fieldClass =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-lg outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40'

/** Sets a new password for someone (create-user Edge Function). Also clears their "forgot password" notice. */
export function ResetPasswordDialog({
  user,
  onClose,
  onDone,
}: {
  user: { id: string; username: string; full_name: string }
  onClose: () => void
  onDone: () => void
}) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  // Shown inside the dialog: a toast would sit behind the modal.
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 6) return setError(es.userError.weak_password)
    setBusy(true)
    setError(null)
    try {
      await manageUser({ action: 'reset_password', user_id: user.id, password })
      onDone()
    } catch (err) {
      setError(es.userError[err instanceof UserAdminError ? err.key : 'unknown'])
      setBusy(false)
    }
  }

  return (
    <Modal title={`${es.users.resetPassword}: ${user.full_name || user.username}`} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.users.newPassword}</span>
          <input
            data-autofocus
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            className={fieldClass}
          />
          <span className="block text-xs text-stone-500">{es.users.passwordHint}</span>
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
          {es.users.savePassword}
        </button>
      </form>
    </Modal>
  )
}
