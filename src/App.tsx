import { HashRouter, Navigate, Route, Routes } from 'react-router'
import { es } from './i18n/es'

// Placeholder shell. Login, role guards and the real screens come in build steps 4–8.
function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{es.app.name}</h1>
      <p className="text-stone-500">{es.app.tagline}</p>
      <p className="mt-6 text-sm text-stone-400">{es.home.comingSoon}</p>
    </main>
  )
}

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
