import { useEffect, useState } from 'react'
import {
  getReminders, saveReminder, sendTestPush, setDayOff, supabase, type Reminder, type ReminderType, type State,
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
    <div className="space-y-3">
      <Title eyebrow="Konto & Erinnerungen">Profil</Title>
      <div className="flex items-center gap-3.5 py-2">
        <span aria-hidden className="flex size-13 items-center justify-center rounded-full bg-green-soft text-green-dark">
          <Icon size={24}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></Icon>
        </span>
        <div>
          <p className="text-[17px] font-semibold">{state.name}</p>
          <p className="text-[13px] text-muted">{owner ? 'Inhaberin · stempelt und bearbeitet' : 'Mitleser · nur Ansicht'}</p>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      <Card className={state.day_off ? 'bg-green-soft ring-[1.5px] ring-green ring-inset' : ''}>
        <Switch label="Heute frei" checked={state.day_off} onChange={toggleDayOff} disabled={!owner}
          hint={state.day_off ? 'Alle Erinnerungen sind für heute stumm.' : 'Schaltet alle Erinnerungen für heute stumm.'} />
      </Card>
      {owner && <PushCard />}
      <div className="flex items-baseline justify-between pt-3">
        <h2 className="text-[17px] font-semibold">Erinnerungen</h2>
        <span className={`text-[13px] font-medium ${state.day_off ? 'text-green-dark' : 'text-muted'}`}>{state.day_off ? 'Heute pausiert' : 'Jede nur einmal pro Anlass'}</span>
      </div>
      {reminders.map((r) => <ReminderCard key={r.type} reminder={r} onChange={update} disabled={!owner} muted={state.day_off} />)}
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
