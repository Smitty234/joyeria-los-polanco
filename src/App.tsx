import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { homePath, useAuth } from './auth/useAuth'
import { RequireRole } from './auth/RequireRole'
import { AppLayout } from './components/AppLayout'
import { FullScreenLoading } from './components/FullScreenLoading'
import { es } from './i18n/es'
import ComingSoon from './pages/ComingSoon'
import Login from './pages/Login'

/** "/" sends each role to its own home screen. */
function HomeRedirect() {
  const { state } = useAuth()
  if (state.status === 'loading') return <FullScreenLoading />
  if (state.status === 'signedOut') return <Navigate to="/login" replace />
  return <Navigate to={homePath(state.profile.role)} replace />
}

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            element={
              <RequireRole>
                <AppLayout />
              </RequireRole>
            }
          >
            <Route path="/venta" element={<ComingSoon title={es.nav.newSale} />} />

            <Route
              element={
                <RequireRole roles={['owner']}>
                  <Outlet />
                </RequireRole>
              }
            >
              <Route path="/ventas" element={<ComingSoon title={es.nav.sales} />} />
              <Route path="/inventario" element={<ComingSoon title={es.nav.inventory} />} />
              <Route path="/admin" element={<ComingSoon title={es.nav.admin} />} />
            </Route>
          </Route>

          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  )
}
