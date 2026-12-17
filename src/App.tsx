import { lazy, Suspense } from 'react'
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { RequireRole } from './auth/RequireRole'
import { homePath, useAuth } from './auth/useAuth'
import { AppLayout } from './components/AppLayout'
import { FullScreenLoading } from './components/FullScreenLoading'
import Login from './pages/Login'
import NewSale from './pages/NewSale'
// Owner screens load on first use, so employees' phones download less.
const Admin = lazy(() => import('./pages/owner/Admin'))
const Inventory = lazy(() => import('./pages/owner/Inventory'))
const SalesDashboard = lazy(() => import('./pages/owner/SalesDashboard'))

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
            {/* Employees and the owner. */}
            <Route path="/venta" element={<NewSale />} />

            <Route
              element={
                <RequireRole roles={['owner']}>
                  <Suspense fallback={<FullScreenLoading />}>
                    <Outlet />
                  </Suspense>
                </RequireRole>
              }
            >
              <Route path="/ventas" element={<SalesDashboard />} />
              <Route path="/inventario" element={<Inventory />} />
              <Route path="/admin/:section?" element={<Admin />} />
            </Route>
          </Route>

          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  )
}
