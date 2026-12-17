import { createClient } from '@supabase/supabase-js'

/**
 * Dev-only mock backend (src/dev/mockSupabase.ts): open the dev server with `?mock`,
 * e.g. http://localhost:5173/?mock#/login. Always false in production builds.
 * In mock mode nothing is sent to the real Supabase project.
 */
export const MOCK_API = import.meta.env.DEV && new URLSearchParams(window.location.search).has('mock')
export const MOCK_URL = 'http://mock-supabase.localhost'

const url = MOCK_API ? MOCK_URL : (import.meta.env.VITE_SUPABASE_URL as string | undefined)
const anonKey = MOCK_API ? 'mock-key' : (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)

if (!url || !anonKey) {
  // Developer-facing error (not shown to staff): copy .env.example to .env.local.
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY (see .env.example).')
}

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    ...(MOCK_API ? { storageKey: 'mock-auth' } : {}),
  },
  // Look up fetch at call time, so the dev mock can replace it.
  global: { fetch: (...args: Parameters<typeof fetch>) => fetch(...args) },
})

/** Staff log in with a username; Supabase Auth needs an email. */
export const USERNAME_DOMAIN = 'lospolanco.app'

export function usernameToEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${USERNAME_DOMAIN}`
}
