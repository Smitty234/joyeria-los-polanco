import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { FullScreenLoading } from '../components/FullScreenLoading'
import type { Role } from '../lib/types'
import { homePath, useAuth } from './useAuth'

/**
 * Guards a route: signed-out users go to /login (and come back afterwards);
 * users without one of `roles` go to their own home screen.
 * This is only UX: the database (RLS + RPC checks) is what enforces access.
 */
export function RequireRole({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') return <FullScreenLoading />
  if (state.status === 'signedOut') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (roles && !roles.includes(state.profile.role)) {
    return <Navigate to={homePath(state.profile.role)} replace />
  }
  return <>{children}</>
}
