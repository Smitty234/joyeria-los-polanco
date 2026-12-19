import { es } from '../i18n/es'
import { updateNow, useUpdateReady } from '../lib/pwa'

/** "Hay una versión nueva" with an Actualizar button, at the top of every screen. */
export function UpdateBanner() {
  const ready = useUpdateReady()
  if (!ready) return null
  return (
    <div role="status" className="sticky top-0 z-40 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-gold-400 px-4 py-2.5 text-center text-black">
      <span className="font-medium">{es.update.ready}</span>
      <button
        type="button"
        onClick={updateNow}
        className="rounded-lg bg-black px-4 py-1.5 text-sm font-semibold text-gold-300 hover:bg-stone-800"
      >
        {es.update.now}
      </button>
    </div>
  )
}
