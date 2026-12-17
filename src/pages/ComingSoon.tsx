import { es } from '../i18n/es'

/** Placeholder for screens built in later steps (5–8 in docs/PLAN.md). */
export default function ComingSoon({ title }: { title: string }) {
  return (
    <section className="py-10 text-center">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-stone-500">{es.common.comingSoon}</p>
    </section>
  )
}
