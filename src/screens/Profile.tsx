import { useEffect, useState } from 'react'
import {
  acceptInvitation, getReminders, getSharing, inviteViewer, leaveOwner, removeViewer, saveReminder, sendTestPush, setDayOff, setName,
  supabase, type Reminder, type ReminderType, type Sharing, type State,
} from '../lib/api'
import { disablePush, enablePush, pushStatus, type PushStatus } from '../lib/push'
import { fmtDuration } from '../lib/time'
import { Button, Card, ErrorText, Field, Icon, messageOf, Switch, Title } from '../ui/kit'

const TEXTS: Record<ReminderType, { title: string; hint: string }> = {
  begin_missing: { title: 'Beginn vergessen', hint: 'Meldet sich, wenn bis dahin noch kein Eintrag existiert.' },
  break_due: { title: 'Pause fällig', hint: 'Meldet sich nach dieser Arbeitszeit ohne Pause.' },
  break_running: { title: 'Pause läuft noch', hint: 'Meldet sich, wenn eine Pause länger dauert.' },
  stop_missing: { title: 'Stopp vergessen', hint: 'Meldet sich, wenn dann noch ein Eintrag läuft.' },
}
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
/** Kurzfassung der Einstellung, z. B. „Mo–Fr · um 08:30“. */
function summary(r: Reminder): string | null {
  if (!r.enabled) return null
  const days = r.weekdays.length === 7 ? 'täglich' : r.weekdays.join(',') === '1,2,3,4,5' ? 'Mo–Fr' : r.weekdays.map((d) => DAYS[d - 1]).join(', ') || 'kein Tag'
  const value = r.time !== null ? `um ${r.time}` : r.duration_minutes ? `nach ${fmtDuration(r.duration_minutes)} h` : ''
  return [days, value].filter(Boolean).join(' · ')
}
const DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

export function Profile({ state, refresh }: { state: State; refresh: () => Promise<boolean> }) {
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [error, setError] = useState('')

  useEffect(() => { getReminders().then(setReminders, (e) => setError(messageOf(e))) }, [])

  const update = async (r: Reminder) => {
    const before = reminders
    setError('')
    setReminders(reminders.map((x) => (x.type === r.type ? r : x)))
    try { await saveReminder(r) } catch (e) { setReminders(before); setError(messageOf(e)) }
  }
  const toggleDayOff = async (on: boolean) => {
    setError('')
    try { await setDayOff(on); await refresh() } catch (e) { setError(messageOf(e)) }
  }
  const signOut = async () => {
    // Nach dem Abmelden soll dieses Gerät keine Erinnerungen mehr bekommen.
    await disablePush().catch(() => {})
    await supabase.auth.signOut({ scope: 'local' })
  }

  return (
    <div className="space-y-3">
      <Title>Profil</Title>
      <div className="flex items-center gap-3.5 py-2">
        <span aria-hidden className="flex size-13 items-center justify-center rounded-full bg-green-soft text-green-dark">
          <Icon size={24}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></Icon>
        </span>
        <NameField name={state.name} onSaved={refresh} />
      </div>
      <ErrorText>{error}</ErrorText>
      <Card className={state.day_off ? 'bg-green-soft ring-[1.5px] ring-green ring-inset' : ''}>
        <Switch label="Heute frei" checked={state.day_off} onChange={toggleDayOff}
          hint={state.day_off ? 'Alle Erinnerungen sind für heute stumm.' : 'Schaltet alle Erinnerungen für heute stumm.'} />
      </Card>
      <PushCard />
      <div className="flex items-baseline justify-between pt-3">
        <h2 className="text-[17px] font-semibold">Erinnerungen</h2>
        <span className={`text-[13px] font-medium ${state.day_off ? 'text-green-dark' : 'text-muted'}`}>{state.day_off ? 'Heute pausiert' : 'Jede nur einmal pro Anlass'}</span>
      </div>
      {reminders.map((r) => <ReminderCard key={r.type} reminder={r} onChange={update} disabled={false} muted={state.day_off} />)}
      <SharingSection refresh={refresh} />
      <button type="button" onClick={signOut} className="flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold text-red active:opacity-70">
        <Icon size={18} strokeWidth={2.2}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" /></Icon>Abmelden
      </button>
    </div>
  )
}

function ReminderCard({ reminder: r, onChange, disabled, muted }: { reminder: Reminder; onChange: (r: Reminder) => void; disabled: boolean; muted: boolean }) {
  const [duration, setDuration] = useState(String(r.duration_minutes ?? ''))
  const [time, setTime] = useState(r.time ?? '')
  const minutes = Number(duration)
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
  return (
    <Card className={muted ? 'opacity-60' : ''}>
      <Switch label={TEXTS[r.type].title} hint={summary(r) ?? TEXTS[r.type].hint} checked={r.enabled} onChange={(enabled) => onChange({ ...r, enabled })} disabled={disabled} />
      {r.enabled && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <p className="text-[13px] leading-[18px] text-muted">{TEXTS[r.type].hint}</p>
          {r.time !== null ? (
            <Field label="Uhrzeit" type="time" value={time} disabled={disabled} onChange={(e) => setTime(e.target.value)}
              onBlur={() => (time ? time !== r.time && onChange({ ...r, time }) : setTime(r.time!))} />
          ) : (
            <Field label={`Dauer in Minuten${valid ? ` (${fmtDuration(minutes)} h)` : ''}`} type="number" inputMode="numeric" min={1} max={1440}
              value={duration} disabled={disabled} onChange={(e) => setDuration(e.target.value)}
              onBlur={() => (valid ? minutes !== r.duration_minutes && onChange({ ...r, duration_minutes: minutes }) : setDuration(String(r.duration_minutes)))} />
          )}
          <div role="group" aria-label="Wochentage" className="grid grid-cols-7 gap-1">
            {DAYS.map((name, i) => {
              const on = r.weekdays.includes(i + 1)
              return (
                <button key={name} type="button" aria-pressed={on} aria-label={DAY_NAMES[i]} disabled={disabled}
                  onClick={() => onChange({ ...r, weekdays: on ? r.weekdays.filter((d) => d !== i + 1) : [...r.weekdays, i + 1].sort() })}
                  className={`min-h-11 rounded-[10px] text-[13px] font-semibold ${on ? 'bg-green text-white' : 'bg-white text-[#3f4943] ring-[1.5px] ring-line ring-inset'}`}>
                  {name}
                </button>
              )
            })}
          </div>
          {r.weekdays.length === 0 && <p className="text-sm text-muted">Kein Tag gewählt, es kommt keine Erinnerung.</p>}
        </div>
      )}
    </Card>
  )
}

function PushCard() {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { pushStatus().then(setStatus) }, [])

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('')
    try { await action() } catch (e) { setError(messageOf(e)) }
    setBusy(false)
  }
  const test = () => run(async () => {
    const { sent, failed } = await sendTestPush()
    if (!sent) throw new Error(failed ? 'Die Testnachricht wurde nicht angenommen. Bitte Push aus- und wieder einschalten.' : 'Es ist noch kein Gerät für Push angemeldet.')
    setMessage(sent === 1 ? 'Gesendet. Die Nachricht sollte gleich erscheinen.' : `An ${sent} Geräte gesendet.`)
  })

  return (
    <Card className="space-y-3">
      {status === 'on'
        ? <div className="flex items-center gap-2.5">
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-green text-white"><Icon size={16} strokeWidth={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon></span>
            <div><h2 className="text-[15px] font-semibold">Push aktiv auf diesem Gerät</h2><p className="text-[13px] text-muted">Ein Tipp auf die Meldung öffnet „Heute“</p></div>
          </div>
        : <h2 className="text-base font-semibold">Push auf diesem Gerät</h2>}
      {status === 'needs-install' && (
        <>
          <p className="flex gap-2.5 text-sm leading-5 text-[#3f4943]">
            <Icon className="mt-0.5 shrink-0 text-green"><rect x="6" y="2.5" width="12" height="19" rx="3" /><path d="M11 18.5h2" /></Icon>
            <span><strong className="font-semibold text-ink">iPhone:</strong> Push geht ab iOS 16.4 und nur, wenn die App auf dem Home-Bildschirm liegt.</span>
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-5">
            <li>Diese Seite in Safari öffnen.</li>
            <li>Auf „Teilen“ tippen, das Quadrat mit dem Pfeil nach oben.</li>
            <li>„Zum Home-Bildschirm“ wählen und bestätigen.</li>
            <li>Die App vom Home-Bildschirm öffnen, anmelden und hier „Push aktivieren“ tippen.</li>
          </ol>
        </>
      )}
      {status === 'unsupported' && <p className="text-muted">Dieser Browser kann keine Push-Nachrichten empfangen.</p>}
      {status === 'denied' && <p className="text-muted">Mitteilungen sind für diese App gesperrt. Bitte in den Einstellungen des Handys erlauben und die App neu öffnen.</p>}
      {status === 'off' && (
        <>
          <p className="text-muted">Noch nicht aktiv. Ohne Push kommen hier keine Erinnerungen an.</p>
          <Button onClick={() => run(async () => setStatus(await enablePush()))} disabled={busy}>Push aktivieren</Button>
        </>
      )}
      {status === 'on' && (
        <>
          <Button variant="outline" className="min-h-12 rounded-[14px] text-[15px]" onClick={test} disabled={busy}>Testnachricht senden</Button>
          <Button variant="plain" className="min-h-11 bg-transparent text-[15px] text-muted" onClick={() => run(async () => { await disablePush(); setStatus('off') })} disabled={busy}>Push ausschalten</Button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}

/** Der eigene Name; so sehen ihn auch die Mitlesenden. */
function NameField({ name, onSaved }: { name: string; onSaved: () => Promise<boolean> }) {
  const [value, setValue] = useState(name)
  const [error, setError] = useState('')
  useEffect(() => setValue(name), [name])
  const save = async () => {
    const next = value.trim()
    if (!next) { setValue(name); return }
    if (next === name) return
    setError('')
    try { await setName(next); await onSaved() } catch (e) { setError(messageOf(e)); setValue(name) }
  }
  return (
    <div className="min-w-0 flex-1">
      <label className="block">
        <span className="sr-only">Dein Name</span>
        <input value={value} maxLength={80} onChange={(e) => setValue(e.target.value)} onBlur={save}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          className="-mx-1.5 block w-full min-w-0 rounded-lg border-0 bg-transparent px-1.5 py-0.5 text-[17px] font-semibold focus:bg-card focus:outline-none" />
      </label>
      <p className="text-[13px] text-muted">Erfasst eigene Zeiten · Name antippen zum Ändern</p>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

/** Wer die eigenen Zeiten sieht, offene Einladungen und wo man selbst mitliest. */
function SharingSection({ refresh }: { refresh: () => Promise<boolean> }) {
  const [sharing, setSharing] = useState<Sharing | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => getSharing().then(setSharing, (e) => setError(messageOf(e)))
  useEffect(() => { load() }, [])

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await action(); await load(); await refresh() } catch (e) { setError(messageOf(e)) }
    setBusy(false)
  }
  const invite = () => run(async () => { await inviteViewer(email); setEmail('') })
  const remove = (who: string, mail: string) => {
    if (confirm(`${who} sieht deine Zeiten danach nicht mehr. Entfernen?`)) run(() => removeViewer(mail))
  }
  const leave = (name: string, owner: string) => {
    if (confirm(`Du siehst die Zeiten von ${name} danach nicht mehr. Beenden?`)) run(() => leaveOwner(owner))
  }
  const row = 'flex items-center gap-3 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0'
  const small = 'min-h-10 shrink-0 rounded-xl px-3.5 text-[15px] font-semibold'

  return (
    <>
      <div className="pt-3">
        <h2 className="text-[17px] font-semibold">Mitlesen</h2>
        <p className="mt-0.5 text-[13px] leading-[18px] text-muted">Eingeladene sehen deine Einträge und können sie exportieren. Ändern können sie nichts.</p>
      </div>
      <ErrorText>{error}</ErrorText>

      {sharing?.invitations.map((i) => (
        <Card key={i.owner_id} className="space-y-3 bg-green-soft ring-[1.5px] ring-green ring-inset">
          <p className="text-[15px] leading-5"><strong className="font-semibold">{i.name}</strong> lädt dich ein, die Arbeitszeiten mitzulesen.</p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button className="min-h-12 rounded-[14px] text-[15px]" disabled={busy} onClick={() => run(() => acceptInvitation(i.owner_id))}>Annehmen</Button>
            <Button variant="plain" className="min-h-12 rounded-[14px] bg-white text-[15px]" disabled={busy} onClick={() => run(() => leaveOwner(i.owner_id))}>Ablehnen</Button>
          </div>
        </Card>
      ))}

      <Card className="space-y-3">
        <h3 className="text-base font-semibold">Wer meine Zeiten sieht</h3>
        {sharing && sharing.viewers.length > 0 && (
          <ul>
            {sharing.viewers.map((v) => (
              <li key={v.email} className={row}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">{v.name ?? v.email}</p>
                  <p className="truncate text-[13px] text-muted">{v.accepted ? (v.name ? `${v.email} · sieht mit` : 'sieht mit') : 'eingeladen, noch nicht angenommen'}</p>
                </div>
                <button type="button" className={`${small} text-red`} disabled={busy} onClick={() => remove(v.name ?? v.email, v.email)}>Entfernen</button>
              </li>
            ))}
          </ul>
        )}
        {sharing && sharing.viewers.length === 0 && <p className="text-sm text-muted">Noch niemand. Lade jemanden mit seiner E-Mail-Adresse ein.</p>}
        <form className="space-y-2.5 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); invite() }}>
          <Field label="E-Mail-Adresse" type="email" inputMode="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" variant="outline" className="min-h-12 rounded-[14px] text-[15px]" disabled={busy || !email.trim()}>Einladen</Button>
          <p className="text-[13px] leading-[18px] text-muted">Es geht keine Mail raus. Sag der Person Bescheid: Sie meldet sich mit dieser Adresse an oder registriert sich und nimmt die Einladung hier im Profil an.</p>
        </form>
      </Card>

      {sharing && sharing.watching.length > 0 && (
        <Card className="space-y-3">
          <h3 className="text-base font-semibold">Ich lese mit bei</h3>
          <ul>
            {sharing.watching.map((w) => (
              <li key={w.owner_id} className={row}>
                <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{w.name}</p>
                <button type="button" className={`${small} text-red`} disabled={busy} onClick={() => leave(w.name, w.owner_id)}>Beenden</button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}
