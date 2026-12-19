import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startUpdateChecks } from './lib/pwa'
import { MOCK_API } from './lib/supabase'

startUpdateChecks()

const root = createRoot(document.getElementById('root')!)
const render = () =>
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

// `import.meta.env.DEV` is inlined as false in builds, so this branch and the
// mock chunk are dropped from production.
if (import.meta.env.DEV && MOCK_API) {
  void import('./dev/mockSupabase').then((m) => {
    m.installMockSupabase()
    render()
  })
} else {
  render()
}
