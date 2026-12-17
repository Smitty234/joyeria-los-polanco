import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { MOCK_API } from './lib/supabase'

const root = createRoot(document.getElementById('root')!)
const render = () =>
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

if (MOCK_API) {
  // Dev only (MOCK_API is false in builds, so this import is dropped).
  void import('./dev/mockSupabase').then((m) => {
    m.installMockSupabase()
    render()
  })
} else {
  render()
}
