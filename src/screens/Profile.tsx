import { useEffect, useState } from 'react'
import {
  getReminders, saveReminder, sendTestPush, setDayOff, supabase, type Reminder, type ReminderType, type State,
} from '../lib/api'
import { disablePush, enablePush, pushStatus, type PushStatus } from '../lib/push'
import { fmtDuration } from '../lib/time'
import { Button, Card, ErrorText, Field, messageOf, Switch, Title } from '../ui/kit'

const TEXTS: Record<ReminderType, { title: string; hint: string }> = {
  begin_missing: { title: 'Beginn vergessen', hint: 'Meldet sich, wenn bis dahin noch kein Eintrag existiert.' },
  break_due: { title: 'Pause fällig', hint: 'Meldet sich nach dieser Arbeitszeit ohne Pause.' },
  break_running: { title: 'Pause läuft noch', hint: 'Meldet sich, wenn eine Pause länger dauert.' },
  stop_missing: { title: 'Stopp vergessen', hint: 'Meldet sich, wenn dann noch ein Eintrag läuft.' },
}
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

export function Profile({ state, refresh }: { state: State; refresh: () => Promise<boolean> }) {
  const owner = state.role === 'owner'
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
    if (owner) await disablePush().catch(() => {})
    await supabase.auth.signOut({ scope: 'local' })
  }

  return (
    <div className="space-y-5">
      <div>
        <Title>Profil</Title>
        <p className="mt-1 text-muted">{state.name}{!owner && ', nur Ansicht'}</p>
      </div>
      <ErrorText>{error}</ErrorText>
      <Card>
        <Switch label="Heute frei" checked={state.day_off} onChange={toggleDayOff} disabled={!owner} />
        <p className="text-sm text-muted">Heute kommen dann keine Erinnerungen.</p>
      </Card>
      {owner && <PushCard />}
      <h2 className="pt-2 text-lg font-bold">Erinnerungen</h2>
      {reminders.map((r) => <ReminderCard key={r.type} reminder={r} onChange={update} disabled={!owner} />)}
      <Button variant="plain" onClick={signOut}>Abmelden</Button>
    </div>
  )
}

function ReminderCard({ reminder: r, onChange, disabled }: { reminder: Reminder; onChange: (r: Reminder) => void; disabled: boolean }) {
  const [duration, setDuration] = useState(String(r.duration_minutes ?? ''))
  const [time, setTime] = useState(r.time ?? '')
  const minutes = Number(duration)
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
  return (
    <Card>
      <Switch label={TEXTS[r.type].title} checked={r.enabled} onChange={(enabled) => onChange({ ...r, enabled })} disabled={disabled} />
      <p className="text-sm text-muted">{TEXTS[r.type].hint}</p>
      {r.enabled && (
        <div className="mt-4 space-y-4">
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
                  className={`min-h-12 rounded-xl text-[15px] font-semibold ${on ? 'bg-green text-white' : 'border border-line bg-white text-muted'}`}>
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
      <h2 className="text-[17px] font-semibold">Push auf diesem Gerät</h2>
      {status === 'needs-install' && (
        <>
          <p className="text-muted">Auf dem iPhone geht Push nur, wenn die App auf dem Home-Bildschirm liegt (ab iOS 16.4):</p>
          <ol className="list-decimal space-y-2 pl-5">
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
          <p className="font-medium text-green">Aktiv</p>
          <Button variant="outline" onClick={test} disabled={busy}>Testnachricht senden</Button>
          <Button variant="plain" className="bg-transparent" onClick={() => run(async () => { await disablePush(); setStatus('off') })} disabled={busy}>Push ausschalten</Button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}
