import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthErrorKey } from '../i18n/es'
import { supabase, usernameToEmail } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { AuthContext, type AuthState } from './useAuth'

const USERNAME_RE = /^[a-z0-9._-]+$/

export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = not read yet; null = no session.
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [loaded, setLoaded] = useState<Profile | null>(null)
  const [notice, setNotice] = useState<AuthErrorKey | null>(null)
  const [greeting, setGreeting] = useState(false)

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    // Keep this callback synchronous: awaiting Supabase calls inside it can deadlock.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) setLoaded(null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id

  // Load the profile (role, active) whenever a different user signs in.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    void supabase
      .from('profiles')
      .select('id, username, full_name, role, active')
      .eq('id', userId)
      .single<Profile>()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !data) {
          setNotice('profileError')
          void supabase.auth.signOut()
        } else if (!data.active) {
          setNotice('inactive')
          void supabase.auth.signOut()
        } else {
          setLoaded(data)
        }
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const signIn = useCallback(async (username: string, password: string): Promise<AuthErrorKey | null> => {
    const name = username.trim().toLowerCase()
    if (!USERNAME_RE.test(name)) return 'invalidUsername'
    if (!password) return 'missingPassword'

    setNotice(null)
    const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(name), password })
    if (!error) {
      setGreeting(true)
      return null
    }
    if (error.code === 'invalid_credentials' || error.status === 400) return 'invalidCredentials'
    if (error.name === 'AuthRetryableFetchError' || !navigator.onLine) return 'network'
    return 'unknown'
  }, [])

  const signOut = useCallback(async () => {
    setNotice(null)
    setGreeting(false)
    await supabase.auth.signOut()
  }, [])

  const dismissGreeting = useCallback(() => setGreeting(false), [])

  const state: AuthState = useMemo(() => {
    if (session === undefined) return { status: 'loading' }
    if (session === null) return { status: 'signedOut' }
    if (loaded?.id === session.user.id) return { status: 'signedIn', session, profile: loaded }
    return { status: 'loading' }
  }, [session, loaded])

  const value = useMemo(
    () => ({ state, notice, signIn, signOut, greeting, dismissGreeting }),
    [state, notice, signIn, signOut, greeting, dismissGreeting],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
