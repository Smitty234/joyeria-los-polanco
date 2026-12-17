import { es } from '../../i18n/es'
import PricesSection from './PricesSection'

/** Owner admin. Categories and users come in build step 8. */
export default function Admin() {
  return (
    <div className="mx-auto max-w-3xl space-y-10 pb-16">
      <h1 className="text-2xl font-semibold">{es.admin.title}</h1>
      <PricesSection />
      <section className="grid gap-3 sm:grid-cols-2">
        {[es.admin.categories, es.admin.users].map((t) => (
          <div key={t} className="rounded-xl border border-stone-200 bg-white p-4 text-stone-500">
            <h2 className="font-semibold text-stone-800">{t}</h2>
            <p className="text-sm">{es.common.comingSoon}</p>
          </div>
        ))}
      </section>
    </div>
  )
}
