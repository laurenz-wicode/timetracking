import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')

const root = createRoot(document.getElementById('root')!)

// Ohne Supabase-Werte würde die App schon beim Laden abbrechen und eine weiße Seite zeigen.
if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_KEY) {
  root.render(
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6">
      <h1 className="text-2xl font-bold">Konfiguration fehlt</h1>
      <p className="text-base leading-[23px] text-muted">
        VITE_SUPABASE_URL und VITE_SUPABASE_KEY sind nicht gesetzt (Modus „{import.meta.env.MODE}“).
        Lokal mit <code>npm run dev:local</code> starten oder die Werte aus <code>.env.example</code> in
        eine passende Env-Datei eintragen.
      </p>
    </main>,
  )
} else {
  import('./App').then(({ App }) => root.render(<StrictMode><App /></StrictMode>))
}
