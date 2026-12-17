import { NavLink, Outlet } from 'react-router'
import logoMark from '../assets/logo-mark.png'
import { useAuth } from '../auth/useAuth'
import { es } from '../i18n/es'

const OWNER_LINKS = [
  { to: '/venta', label: es.nav.newSale },
  { to: '/ventas', label: es.nav.sales },
  { to: '/inventario', label: es.nav.inventory },
  { to: '/admin', label: es.nav.admin },
]

/** Header (logo top-left, user + logout top-right), owner nav, then the page. */
export function AppLayout() {
  const { state, signOut } = useAuth()
  if (state.status !== 'signedIn') return null
  const { profile } = state
  const isOwner = profile.role === 'owner'

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-black text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
          <img src={logoMark} alt="" className="size-11 shrink-0 select-none" draggable={false} />
          <span className="font-serif text-sm leading-tight tracking-[0.18em] text-gold-300 uppercase sm:text-base">
            {es.app.name}
          </span>

          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-medium">{profile.full_name || profile.username}</div>
              <div className="text-xs text-stone-400">{es.roles[profile.role]}</div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg border border-stone-700 px-3 py-2 text-sm text-stone-200 hover:border-gold-400 hover:text-gold-300 focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:outline-none"
            >
              {es.nav.logout}
            </button>
          </div>
        </div>

        {isOwner && (
          <nav className="border-t border-stone-800">
            <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {OWNER_LINKS.map((l) => (
                <li key={l.to} className="shrink-0">
                  <NavLink
                    to={l.to}
                    className={({ isActive }) =>
                      `block border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                        isActive
                          ? 'border-gold-400 text-gold-300'
                          : 'border-transparent text-stone-400 hover:text-stone-100'
                      }`
                    }
                  >
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4">
        <Outlet />
      </main>
    </div>
  )
}
