import { useEffect } from 'react'
import type { ToastState } from './useToast'

/** Message at the bottom of the screen; hides itself after a few seconds. */
export function Toast({ toast, onHide }: { toast: ToastState | null; onHide: () => void }) {
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(onHide, toast.kind === 'error' ? 6000 : 3500)
    return () => clearTimeout(t)
  }, [toast, onHide])

  if (!toast) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <div
        key={toast.id}
        role={toast.kind === 'error' ? 'alert' : 'status'}
        className={`pointer-events-auto max-w-md rounded-xl px-5 py-3 text-center text-base font-medium shadow-lg ${
          toast.kind === 'error' ? 'bg-red-700 text-white' : 'bg-stone-900 text-gold-200'
        }`}
      >
        {toast.text}
      </div>
    </div>
  )
}
