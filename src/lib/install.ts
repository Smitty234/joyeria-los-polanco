// "Install the app" support. Chrome and Edge (desktop and Android) fire
// `beforeinstallprompt` when the PWA can be installed; we keep the event so a
// button can open the browser's install dialog. Safari (iPhone/iPad) has no such
// event: there the user adds it from the Share menu, so we show a hint instead.

import { useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

// Registered when this module loads (at startup), because the event can fire before any screen mounts.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault() // we show our own button instead of the browser's banner
  deferred = e as BeforeInstallPromptEvent
  notify()
})
window.addEventListener('appinstalled', () => {
  deferred = null
  notify()
})

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

async function install() {
  const e = deferred
  if (!e) return
  await e.prompt()
  await e.userChoice
  deferred = null
  notify()
}

/** A function that opens the browser's install dialog, or null when the browser can't offer it now. */
export function useInstallPrompt(): (() => Promise<void>) | null {
  const available = useSyncExternalStore(subscribe, () => deferred !== null)
  return available ? install : null
}

/** Already running as an installed app. */
export const isStandalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone or iPad (iPadOS reports itself as a Mac with touch). */
export const isIos =
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
