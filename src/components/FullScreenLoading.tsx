import { es } from '../i18n/es'

export function FullScreenLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-live="polite">
      <span className="size-8 animate-spin rounded-full border-4 border-gold-200 border-t-gold-600" aria-hidden />
      <span className="sr-only">{es.common.loading}</span>
    </div>
  )
}
