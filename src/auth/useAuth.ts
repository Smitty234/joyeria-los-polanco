import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { AuthErrorKey } from '../i18n/es'
import type { Profile, Role } from '../lib/types'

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
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** Where each role lands after logging in. */
export function homePath(role: Role): string {
  return role === 'owner' ? '/ventas' : '/venta'
}
