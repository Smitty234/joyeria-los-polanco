import { lazy, Suspense } from 'react'
import { HashRouter, Navigate, Outlet, Route, Routes, useOutletContext } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { RequireRole } from './auth/RequireRole'
import { homePath, useAuth } from './auth/useAuth'
import { AppLayout } from './components/AppLayout'
import { FullScreenLoading } from './components/FullScreenLoading'
import { UpdateBanner } from './components/UpdateBanner'
import Login from './pages/Login'
import MySales from './pages/MySales'
import NewSale from './pages/NewSale'
import { MANAGER_ROLES } from './lib/types'
// Owner/developer screens load on first use, so employees' phones download less.
const Admin = lazy(() => import('./pages/owner/Admin'))
const Inventory = lazy(() => import('./pages/owner/Inventory'))
const Notices = lazy(() => import('./pages/owner/Notices'))
const SalesDashboard = lazy(() => import('./pages/owner/SalesDashboard'))

/** Nested outlet that passes on the layout's context (see LayoutContext in AppLayout). */
function PassThroughOutlet() {
  return <Outlet context={useOutletContext()} />
}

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
      <UpdateBanner />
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
            {/* Everyone. */}
            <Route path="/venta" element={<NewSale />} />
            <Route path="/mis-ventas" element={<MySales />} />
            {/* Employees only see the stock; the owner and the developer change it. */}
            <Route
              path="/inventario"
              element={
                <Suspense fallback={<FullScreenLoading />}>
                  <Inventory />
                </Suspense>
              }
            />

            <Route
              element={
                <RequireRole roles={MANAGER_ROLES}>
                  <Suspense fallback={<FullScreenLoading />}>
                    <PassThroughOutlet />
                  </Suspense>
                </RequireRole>
              }
            >
              <Route path="/ventas" element={<SalesDashboard />} />
              <Route path="/avisos" element={<Notices />} />
              <Route path="/admin/:section?" element={<Admin />} />
            </Route>
          </Route>

          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  )
}
