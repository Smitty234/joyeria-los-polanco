import { useEffect, useRef, type ReactNode } from 'react'
import { es } from '../i18n/es'

/**
 * Accessible dialog built on <dialog>: Esc and the ✕ close it. A field marked data-autofocus gets focus on open.
 * `wide` fits a long form (it scrolls inside the dialog).
 */
export function Modal({
  title,
  onClose,
  wide,
  children,
}: {
  title: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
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
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl ${wide ? 'max-w-xl' : 'max-w-md'} bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/50`}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-5 py-3">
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
