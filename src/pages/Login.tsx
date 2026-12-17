import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import logoFull from '../assets/logo-full-dark.png'
import { homePath, useAuth } from '../auth/useAuth'
import { es, type AuthErrorKey } from '../i18n/es'

export default function Login() {
  const { state, notice, signIn } = useAuth()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [awaitingProfile, setAwaitingProfile] = useState(false)
  const [error, setError] = useState<AuthErrorKey | null>(null)

  if (state.status === 'signedIn') {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from && from !== '/login' ? from : homePath(state.profile.role)} replace />
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const err = await signIn(username, password)
    setSubmitting(false)
    if (err) setError(err)
    else setAwaitingProfile(true)
  }

  const message = error ?? notice
  // After a successful sign-in the profile is still loading: keep the button busy.
  // If the account turns out inactive, the state goes back to signedOut.
  const busy = submitting || (awaitingProfile && state.status === 'loading')

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-black px-6 py-10 text-white">
      <img src={logoFull} alt={es.app.name} className="w-56 select-none sm:w-64" draggable={false} />

      <form onSubmit={onSubmit} className="mt-4 w-full max-w-sm space-y-5" noValidate>
        <h1 className="sr-only">{es.login.title}</h1>

        <div className="space-y-1.5">
          <label htmlFor="username" className="block text-sm font-medium text-stone-300">
            {es.login.username}
          </label>
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="block w-full rounded-lg border border-stone-700 bg-stone-900 px-4 py-3 text-lg text-white outline-none focus:border-gold-400 focus:ring-2 focus:ring-gold-400/40"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="block text-sm font-medium text-stone-300">
            {es.login.password}
          </label>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block w-full rounded-lg border border-stone-700 bg-stone-900 py-3 pr-14 pl-4 text-lg text-white outline-none focus:border-gold-400 focus:ring-2 focus:ring-gold-400/40"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? es.login.hidePassword : es.login.showPassword}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-stone-400 hover:text-gold-300 focus-visible:text-gold-300 focus-visible:outline-none"
            >
              <EyeIcon open={showPassword} />
            </button>
          </div>
        </div>

        {message && (
          <p role="alert" className="rounded-lg border border-red-500/40 bg-red-950/60 px-4 py-3 text-sm text-red-200">
            {es.authError[message]}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-gold-500 px-4 py-3 text-lg font-semibold text-black transition hover:bg-gold-400 focus-visible:ring-2 focus-visible:ring-gold-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black focus-visible:outline-none disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? es.login.submitting : es.login.submit}
        </button>

        <p className="text-center text-sm text-stone-500">{es.login.forgot}</p>
      </form>
    </main>
  )
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M3 3l18 18" />}
    </svg>
  )
}
