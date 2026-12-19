import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Modal } from '../../components/Modal'
import { ResetPasswordDialog } from '../../components/ResetPasswordDialog'
import { Toast } from '../../components/Toast'
import { useToast } from '../../components/useToast'
import { es, t } from '../../i18n/es'
import { fetchProfiles, manageUser, UserAdminError, type UserRow } from '../../lib/api'
import { usernameToEmail } from '../../lib/supabase'
import type { Role } from '../../lib/types'

/** Same rule as public.can_manage_user and the Edge Function. */
function canManage(me: Role | null, target: Role): boolean {
  return me === 'developer' ? target !== 'developer' : me === 'owner' && target === 'employee'
}
const fieldClass =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-lg outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40'

const errorText = (err: unknown) => es.userError[err instanceof UserAdminError ? err.key : 'unknown']

/**
 * Accounts (via the create-user Edge Function). The developer creates and manages owners
 * (and can help employees); owners create and manage employees. Everyone can reset their
 * own password and change their own name.
 */
export default function UsersSection() {
  const { state } = useAuth()
  const myId = state.status === 'signedIn' ? state.profile.id : null
  const myRole = state.status === 'signedIn' ? state.profile.role : null
  const [users, setUsers] = useState<UserRow[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [resetFor, setResetFor] = useState<UserRow | null>(null)
  const [renaming, setRenaming] = useState<UserRow | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const { toast, show, hide } = useToast()

  const reload = useCallback(async () => setUsers(await fetchProfiles()), [])

  useEffect(() => {
    let cancelled = false
    fetchProfiles().then(
      (u) => !cancelled && setUsers(u),
      () => !cancelled && setLoadError(true),
    )
    return () => {
      cancelled = true
    }
  }, [])

  async function toggleActive(u: UserRow) {
    const name = u.full_name || u.username
    if (u.active && !window.confirm(t(es.users.confirmDeactivate, { name }))) return
    setBusyId(u.id)
    try {
      await manageUser({ action: 'set_active', user_id: u.id, active: !u.active })
      show(u.active ? es.users.deactivated : es.users.activated)
      await reload()
    } catch (err) {
      show(errorText(err), 'error')
    } finally {
      setBusyId(null)
    }
  }

  if (loadError) return <p className="text-red-700">{es.common.loadError}</p>

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold">{es.users.title}</h2>
        <p className="text-sm text-stone-500">{es.users.intro}</p>
      </div>

      {users == null ? (
        <p className="text-stone-500">{es.common.loading}</p>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white shadow-sm">
          {users.map((u) => {
            const self = u.id === myId
            const manageable = canManage(myRole, u.role)
            return (
            <li key={u.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${u.active ? '' : 'bg-stone-50'}`}>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  {u.full_name || u.username}{' '}
                  {u.id === myId && <span className="font-normal text-stone-500">{es.users.you}</span>}
                </div>
                <div className="text-sm text-stone-500">
                  {u.username} · {es.roles[u.role]}
                </div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
                }`}
              >
                {u.active ? es.users.active : es.users.inactive}
              </span>
              {(self || manageable) && (
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => setRenaming(u)}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:border-gold-500"
                >
                  {es.users.editName}
                </button>
                <button
                  type="button"
                  onClick={() => setResetFor(u)}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:border-gold-500"
                >
                  {es.users.resetPassword}
                </button>
                {!self && (
                  <button
                    type="button"
                    disabled={busyId === u.id}
                    onClick={() => void toggleActive(u)}
                    className={`rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50 ${
                      u.active
                        ? 'border-red-200 text-red-700 hover:bg-red-50'
                        : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                    }`}
                  >
                    {u.active ? es.users.deactivate : es.users.activate}
                  </button>
                )}
              </div>
              )}
            </li>
            )
          })}
        </ul>
      )}

      <CreateUserForm
        creatorRole={myRole}
        onCreated={async () => {
          show(es.users.created)
          await reload()
        }}
        onError={(err) => show(errorText(err), 'error')}
      />

      {renaming && (
        <NameDialog
          user={renaming}
          onClose={() => setRenaming(null)}
          onDone={async () => {
            setRenaming(null)
            show(es.users.nameSaved)
            await reload()
          }}
        />
      )}

      {resetFor && (
        <ResetPasswordDialog
          user={resetFor}
          onClose={() => setResetFor(null)}
          onDone={() => {
            setResetFor(null)
            show(es.users.passwordChanged)
          }}
        />
      )}

      <Toast toast={toast} onHide={hide} />
    </section>
  )
}

function CreateUserForm({
  creatorRole,
  onCreated,
  onError,
}: {
  creatorRole: Role | null
  onCreated: () => Promise<void>
  onError: (err: unknown) => void
}) {
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const cleanUsername = username.trim().toLowerCase()

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!/^[a-z0-9._-]{2,32}$/.test(cleanUsername)) return onError(new UserAdminError('invalid_username'))
    if (password.length < 6) return onError(new UserAdminError('weak_password'))
    setBusy(true)
    try {
      await manageUser({ action: 'create', username: cleanUsername, full_name: fullName.trim(), password })
      setFullName('')
      setUsername('')
      setPassword('')
      await onCreated()
    } catch (err) {
      onError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-xl border border-dashed border-stone-300 p-4" noValidate>
      <h3 className="font-semibold">{es.users.createTitle}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.users.fullName}</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" className={fieldClass} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.users.username}</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={fieldClass}
          />
          <span className="block text-xs text-stone-500">{es.users.usernameHint}</span>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.users.password}</span>
          <input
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
      </div>
      <p className="text-sm text-stone-600">
        <span className="font-medium">{es.users.role}:</span>{' '}
        {creatorRole === 'developer' ? `${es.roles.owner}. ${es.users.createsOwner}` : es.users.createsEmployee}
      </p>
      {cleanUsername && <p className="text-xs text-stone-400">{usernameToEmail(cleanUsername)}</p>}
      <button
        type="submit"
        disabled={busy}
        className="rounded-xl bg-gold-500 px-6 py-3 font-semibold text-black hover:bg-gold-400 disabled:opacity-60"
      >
        {busy ? es.users.creating : es.users.create}
      </button>
    </form>
  )
}

function NameDialog({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(user.full_name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const clean = name.trim()
    if (!clean || clean.length > 60) return setError(es.userError.invalid_name)
    setBusy(true)
    setError(null)
    try {
      await manageUser({ action: 'set_name', user_id: user.id, full_name: clean })
      onDone()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Modal title={`${es.users.editName}: ${user.username}`} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-600">{es.users.fullName}</span>
          <input data-autofocus value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={fieldClass} />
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
          {es.users.saveName}
        </button>
      </form>
    </Modal>
  )
}
