import { useState } from 'react'
import { supabase } from '../lib/api'
import { AppMark, Button, ErrorText, Field, Icon } from '../ui/kit'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      setError(error.code === 'invalid_credentials' ? 'E-Mail oder Passwort stimmt nicht.'
        : error.status ? 'Anmelden ist gerade nicht möglich. Bitte später noch einmal versuchen.' : 'Keine Verbindung zum Server.')
      setBusy(false)
    }
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-6 pt-[env(safe-area-inset-top)] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="flex flex-1 flex-col justify-center gap-9 py-10">
        <div className="space-y-4.5">
          <AppMark size={64} />
          <div>
            <h1 className="text-4xl font-bold tracking-[-0.03em]">Zeiterfassung</h1>
            <p className="mt-1.5 text-base leading-[23px] text-muted">Arbeitszeit stempeln, korrigieren und als Excel exportieren.</p>
          </div>
        </div>
        <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <Field label="E-Mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label="Passwort" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <ErrorText>{error}</ErrorText>
          <Button type="submit" className="mt-1.5" disabled={busy}>{busy ? 'Meldet an …' : 'Anmelden'}</Button>
        </form>
      </div>
      <p className="flex items-start gap-2.5 rounded-2xl bg-card px-4 py-3.5 text-[13px] leading-[19px] text-[#3f4943]">
        <Icon size={18} className="mt-px shrink-0 text-muted"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon>
        Keine Registrierung. Die beiden Konten werden manuell angelegt.
      </p>
    </main>
  )
}
