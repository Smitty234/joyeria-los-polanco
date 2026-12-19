/// <reference types="vite-plugin-pwa/client" />
// App updates. The service worker keeps a copy of the app for offline use, so a
// new version only shows after the old copy is replaced. We check for a new
// version on start, every 30 minutes and whenever the app comes back to the
// screen. When one is ready, a banner offers "Actualizar" (we don't reload on
// our own, so a sale being typed is never lost). Closing every window of the
// app also switches to the new version.

import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

const CHECK_EVERY_MS = 30 * 60 * 1000

let needRefresh = false
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null
const listeners = new Set<() => void>()

export function startUpdateChecks() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      needRefresh = true
      listeners.forEach((l) => l())
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => {
        if (navigator.onLine) void registration.update().catch(() => {})
      }
      setInterval(check, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** True when a new version is downloaded and waiting. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, () => needRefresh)
}

/** Switches to the new version and reloads the page. */
export function updateNow() {
  void applyUpdate?.(true)
}
