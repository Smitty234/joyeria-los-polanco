import { useEffect, useRef, type ReactNode } from 'react'
import { es } from '../i18n/es'

/** Accessible dialog built on <dialog>: Esc and the ✕ close it. A field marked data-autofocus gets focus on open. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) {
      d.showModal()
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    }
    return () => d?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={es.common.close}
          className="flex size-9 items-center justify-center rounded-full text-xl text-stone-500 hover:bg-stone-100"
        >
          ✕
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  )
}
