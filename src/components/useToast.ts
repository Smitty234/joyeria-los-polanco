import { useCallback, useRef, useState } from 'react'

export type ToastKind = 'success' | 'error'

export interface ToastState {
  id: number
  kind: ToastKind
  text: string
}

/** Minimal toast state: `show(text)` displays a message (render it with <Toast>). */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null)
  const counter = useRef(0)
  const show = useCallback((text: string, kind: ToastKind = 'success') => {
    counter.current += 1
    setToast({ id: counter.current, kind, text })
  }, [])
  const hide = useCallback(() => setToast(null), [])
  return { toast, show, hide }
}
