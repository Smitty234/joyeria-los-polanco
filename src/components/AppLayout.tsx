import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import logoMark from '../assets/logo-mark.png'
import { useAuth } from '../auth/useAuth'
import { es, t } from '../i18n/es'
import { fetchPendingNotices } from '../lib/api'
import { partOfDay } from '../lib/format'
import { useInstallPrompt } from '../lib/install'
import { firstName, isManager } from '../lib/types'

interface NavItem {
  to: string
  label: string
  badge?: boolean
}

const EMPLOYEE_LINKS: NavItem[] = [
  { to: '/venta', label: es.nav.newSale },
  { to: '/mis-ventas', label: es.nav.mySales },
  { to: '/inventario', label: es.nav.inventory },
]

const MANAGER_LINKS: NavItem[] = [
  { to: '/venta', label: es.nav.newSale },
  { to: '/ventas', label: es.nav.sales },
  { to: '/inventario', label: es.nav.inventory },
  { to: '/avisos', label: es.nav.notices, badge: true },
  { to: '/admin', label: es.nav.admin },
]

const NOTICES_POLL_MS = 60_000

/** What pages get from useOutletContext(): call it after handling a notice to update the badge. */
export interface LayoutContext {
  refreshNotices: () => void
}

/** Pending notices for the owner/developer: on load, on each page change, on focus and every minute. */
function usePendingNotices(enabled: boolean) {
  const [count, setCount] = useState(0)
  const [tick, setTick] = useState(0)
  const { pathname } = useLocation()
  const refresh = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    fetchPendingNotices().then(
      (n) => !cancelled && setCount(n),
      () => {}, // keep the last count; the next poll retries
    )
    return () => {
      cancelled = true
    }
  }, [enabled, tick, pathname])

  useEffect(() => {
    if (!enabled) return
    const id = setInterval(refresh, NOTICES_POLL_MS)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', refresh)
    }
  }, [enabled, refresh])

  return { count: enabled ? count : 0, refresh }
}

/** Header (logo top-left, greeting + logout top-right), the role's tabs, welcome message, then the page. */
export function AppLayout() {
  const { state, signOut, greeting, dismissGreeting } = useAuth()
  const manager = state.status === 'signedIn' && isManager(state.profile.role)
  const notices = usePendingNotices(manager)
  const install = useInstallPrompt()
  if (state.status !== 'signedIn') return null
  const { profile } = state
  const name = firstName(profile)
  const context: LayoutContext = { refreshNotices: notices.refresh }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-black text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
          <img src={logoMark} alt="" className="size-11 shrink-0 select-none" draggable={false} />
          <div className="min-w-0 leading-tight">
            <div className="font-serif text-sm tracking-[0.18em] text-gold-300 uppercase sm:text-base">{es.app.name}</div>
            <div className="truncate text-xs text-stone-400 sm:hidden">{t(es.greeting.headerHello, { name })}</div>
          </div>

          <div className="ml-auto flex items-center gap-3">
            {install && (
              <button
                type="button"
                onClick={() => void install()}
                className="hidden rounded-lg border border-gold-600 px-3 py-2 text-sm text-gold-300 hover:bg-gold-600/20 sm:block"
              >
                {es.nav.install}
              </button>
            )}
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-medium">{t(es.greeting.headerHello, { name })}</div>
              <div className="text-xs text-stone-400">{es.roles[profile.role]}</div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="shrink-0 rounded-lg border border-stone-700 px-3 py-2 text-sm text-stone-200 hover:border-gold-400 hover:text-gold-300 focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:outline-none"
            >
              {es.nav.logout}
            </button>
          </div>
        </div>

        <nav className="border-t border-stone-800">
          <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(manager ? MANAGER_LINKS : EMPLOYEE_LINKS).map((l) => (
              <li key={l.to} className="shrink-0">
                <NavLink
                  to={l.to}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                      isActive
                        ? 'border-gold-400 text-gold-300'
                        : 'border-transparent text-stone-400 hover:text-stone-100'
                    }`
                  }
                >
                  {l.label}
                  {l.badge && notices.count > 0 && (
                    <span className="min-w-5 rounded-full bg-gold-400 px-1.5 text-center text-xs leading-5 font-bold text-black tabular-nums">
                      {notices.count}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4">
        {greeting && <Welcome name={name} notices={notices.count} onClose={dismissGreeting} />}
        <Outlet context={context} />
      </main>
    </div>
  )
}

const WELCOME_MS = 10_000

/**
 * "¡Hola, Frank! Buenos días…" right after logging in. Hides itself after a few seconds,
 * unless notices are waiting (then it stays, with its "Ver avisos" link, until closed).
 */
function Welcome({ name, notices, onClose }: { name: string; notices: number; onClose: () => void }) {
  const [part] = useState(() => partOfDay())

  useEffect(() => {
    if (notices > 0) return
    const id = setTimeout(onClose, WELCOME_MS)
    return () => clearTimeout(id)
  }, [onClose, notices])

  return (
    <div
      role="status"
      className="mb-5 flex items-start gap-4 rounded-2xl border border-gold-300 bg-gradient-to-r from-stone-900 to-stone-800 px-5 py-4 text-white shadow-md"
    >
      <span className="text-3xl" aria-hidden>
        {part === 'evening' ? '🌙' : part === 'morning' ? '☀️' : '👋'}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-serif text-2xl text-gold-300">{t(es.greeting.hello, { name })}</p>
        <p className="text-stone-200">{t(es.greeting.line, { part: es.greeting[part] })}</p>
        {notices > 0 && (
          <p className="mt-1 text-sm text-gold-200">
            {notices === 1 ? es.greeting.oneNotice : t(es.greeting.notices, { n: notices })}{' '}
            <Link to="/avisos" onClick={onClose} className="font-semibold underline underline-offset-2">
              {es.greeting.seeNotices}
            </Link>
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={es.common.close}
        className="flex size-8 shrink-0 items-center justify-center rounded-full text-stone-400 hover:bg-white/10 hover:text-white"
      >
        ✕
      </button>
    </div>
  )
}
