import { useState } from 'react'
import { supabase } from '../lib/api'
import { AppMark, Button, ErrorText, Field, Icon } from '../ui/kit'

type Mode = 'login' | 'register' | 'sent'

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'E-Mail oder Passwort stimmt nicht.',
  email_not_confirmed: 'Deine E-Mail-Adresse ist noch nicht bestätigt. Bitte klicke auf den Link in der Mail.',
  user_already_exists: 'Mit dieser Adresse gibt es schon ein Konto. Bitte anmelden.',
  email_exists: 'Mit dieser Adresse gibt es schon ein Konto. Bitte anmelden.',
  weak_password: 'Das Passwort ist zu schwach. Bitte mindestens 8 Zeichen, gemischt aus Buchstaben und Zahlen.',
  email_address_invalid: 'Diese E-Mail-Adresse wird nicht angenommen.',
  over_email_send_rate_limit: 'Gerade wurden zu viele Mails verschickt. Bitte in ein paar Minuten noch einmal versuchen.',
  over_request_rate_limit: 'Zu viele Versuche. Bitte in ein paar Minuten noch einmal versuchen.',
  signup_disabled: 'Die Registrierung ist gerade abgeschaltet.',
}
const messageOf = (error: { code?: string; status?: number }) =>
  (error.code && MESSAGES[error.code])
  ?? (error.status ? 'Das ist gerade nicht möglich. Bitte später noch einmal versuchen.' : 'Keine Verbindung zum Server.')

// Ein abgelaufener oder schon benutzter Bestätigungslink kommt mit einem Fehler im Adress-Anker zurück.
function linkError() {
  const params = new URLSearchParams(location.hash.slice(1))
  if (!params.get('error')) return ''
  history.replaceState(null, '', location.pathname + location.search)
  return 'Der Bestätigungslink ist abgelaufen oder wurde schon benutzt. Bitte anmelden oder eine neue Mail anfordern.'
}

export function Login() {
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(linkError)
  const [info, setInfo] = useState('')
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [busy, setBusy] = useState(false)

  const switchTo = (next: Mode) => { setMode(next); setError(''); setInfo(''); setUnconfirmed(false) }
  const address = email.trim().toLowerCase()

  const login = async () => {
    const { error } = await supabase.auth.signInWithPassword({ email: address, password })
    if (error) { setError(messageOf(error)); setUnconfirmed(error.code === 'email_not_confirmed') }
  }
  const register = async () => {
    if (password.length < 8) { setError('Das Passwort braucht mindestens 8 Zeichen.'); return }
    const { data, error } = await supabase.auth.signUp({
      email: address, password, options: { data: { name: name.trim() }, emailRedirectTo: location.origin },
    })
    if (error) { setError(messageOf(error)); return }
    // Ohne Sitzung wartet das Konto auf die Bestätigung der Adresse. Eine schon
    // registrierte Adresse meldet Supabase absichtlich genauso, ohne neue Mail.
    if (!data.session) setMode('sent')
  }
  const resend = async () => {
    setBusy(true); setError(''); setInfo('')
    const { error } = await supabase.auth.resend({ type: 'signup', email: address, options: { emailRedirectTo: location.origin } })
    if (error) setError(messageOf(error))
    else setInfo('Die Mail ist unterwegs. Schau auch im Spam-Ordner nach.')
    setBusy(false)
  }
  const submit = async () => {
    setBusy(true); setError(''); setInfo(''); setUnconfirmed(false)
    await (mode === 'register' ? register() : login())
    setBusy(false)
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

        {mode === 'sent' ? (
          <div className="space-y-4">
            <div className="flex gap-3 rounded-[20px] bg-green-soft p-4">
              <Icon size={22} className="mt-0.5 shrink-0 text-green-dark"><path d="M4 6h16v12H4zM4 7l8 6 8-6" /></Icon>
              <div className="space-y-1.5 text-[15px] leading-[21px]">
                <p className="font-semibold">Bitte bestätige deine E-Mail-Adresse.</p>
                <p>Wir haben einen Link an <strong className="font-semibold break-all">{address}</strong> geschickt. Nach dem Klick darauf kannst du dich hier anmelden.</p>
              </div>
            </div>
            {info && <p role="status" className="text-sm text-muted">{info}</p>}
            <ErrorText>{error}</ErrorText>
            <Button onClick={() => { switchTo('login'); setPassword('') }}>Zur Anmeldung</Button>
            <Button variant="plain" className="bg-transparent text-[15px] text-muted" onClick={resend} disabled={busy}>Keine Mail bekommen? Neu senden</Button>
          </div>
        ) : (
          <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); submit() }}>
            {mode === 'register' && (
              <Field label="Name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            )}
            <Field label="E-Mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <Field label={mode === 'register' ? 'Passwort (mindestens 8 Zeichen)' : 'Passwort'} type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required minLength={mode === 'register' ? 8 : undefined}
              value={password} onChange={(e) => setPassword(e.target.value)} />
            <ErrorText>{error}</ErrorText>
            {info && <p role="status" className="text-sm text-muted">{info}</p>}
            {unconfirmed && (
              <button type="button" onClick={resend} disabled={busy} className="text-[15px] font-semibold text-green">Bestätigungsmail neu senden</button>
            )}
            <Button type="submit" className="mt-1.5" disabled={busy}>
              {mode === 'register' ? (busy ? 'Registriert …' : 'Konto anlegen') : (busy ? 'Meldet an …' : 'Anmelden')}
            </Button>
          </form>
        )}
      </div>

      {mode !== 'sent' && (
        <p className="text-center text-[15px] text-muted">
          {mode === 'login' ? 'Noch kein Konto? ' : 'Schon ein Konto? '}
          <button type="button" className="font-semibold text-green" onClick={() => switchTo(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'Registrieren' : 'Anmelden'}
          </button>
        </p>
      )}
    </main>
  )
}
