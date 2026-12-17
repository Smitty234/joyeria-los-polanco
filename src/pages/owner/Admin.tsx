import { NavLink, Navigate, useParams } from 'react-router'
import { es } from '../../i18n/es'
import CategoriesSection from './CategoriesSection'
import PricesSection from './PricesSection'
import UsersSection from './UsersSection'

const SECTIONS = [
  { key: 'precios', label: es.admin.prices, element: <PricesSection /> },
  { key: 'categorias', label: es.admin.categories, element: <CategoriesSection /> },
  { key: 'usuarios', label: es.admin.users, element: <UsersSection /> },
] as const

/** Owner admin: /admin/precios, /admin/categorias, /admin/usuarios. */
export default function Admin() {
  const { section } = useParams()
  const current = SECTIONS.find((s) => s.key === section)
  if (!current) return <Navigate to="/admin/precios" replace />

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-16">
      <h1 className="text-2xl font-semibold">{es.admin.title}</h1>
      <nav className="flex gap-1 rounded-xl bg-stone-200/70 p-1" aria-label={es.admin.title}>
        {SECTIONS.map((s) => (
          <NavLink
            key={s.key}
            to={`/admin/${s.key}`}
            className={({ isActive }) =>
              `flex-1 rounded-lg px-3 py-2 text-center text-sm font-semibold transition ${
                isActive ? 'bg-stone-900 text-gold-300 shadow' : 'text-stone-600 hover:text-stone-900'
              }`
            }
          >
            {s.label}
          </NavLink>
        ))}
      </nav>
      {current.element}
    </div>
  )
}
