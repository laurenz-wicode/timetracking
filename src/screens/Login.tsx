import { useState } from 'react'
import { supabase } from '../lib/api'
import { Button, ErrorText, Field, Title } from '../ui/kit'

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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Title>Zeiterfassung</Title>
        <Field label="E-Mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Passwort" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy}>{busy ? 'Meldet an …' : 'Anmelden'}</Button>
      </form>
    </main>
  )
}
