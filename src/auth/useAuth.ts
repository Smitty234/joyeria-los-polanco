import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { AuthErrorKey } from '../i18n/es'
import { isManager, type Profile, type Role } from '../lib/types'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; session: Session; profile: Profile }

export interface AuthContextValue {
  state: AuthState
  /** Why the last session ended on its own (e.g. account deactivated). Shown on the login page. */
  notice: AuthErrorKey | null
  signIn: (username: string, password: string) => Promise<AuthErrorKey | null>
  signOut: () => Promise<void>
  /** True right after a login typed on this device, until the welcome message is closed. */
  greeting: boolean
  dismissGreeting: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** Where each role lands after logging in. */
export function homePath(role: Role): string {
  return isManager(role) ? '/ventas' : '/venta'
}
