import { useEffect, useRef, useState } from 'react'
import { NoConnection, saveEntry, serverNow, stamp, type StampAction, type State } from '../lib/api'
import {
  clipBreaks, entryTotals, fmtClock, fmtDay, fmtDuration, fmtTime, liveWorkMs, LONG_RUNNING_MS, openBreak, sumTotals, toLocal, type Entry,
} from '../lib/time'
import { resolve } from '../ui/Editor'
import { EntryRow } from '../ui/EntryRow'
import { AppMark, Button, Card, ErrorText, Field, Icon, messageOf, Title, useNow } from '../ui/kit'

export function Today({ state, stale, setState, refresh, onEdit }: {
  state: State; stale: boolean; setState: (s: State) => void; refresh: () => Promise<boolean>; onEdit: (e: Entry) => void
}) {
  const now = useNow(1000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Ein Stempel ohne Antwort: nur zeigen, bis der Server wieder den echten Stand liefert.
  const [unsure, setUnsure] = useState(false)
  const lockedUntil = useRef(0)
  const [stillWorking, setStillWorking] = useState(() => localStorage.getItem('still-working'))

  useEffect(() => {
    const clear = () => setError('')
    window.addEventListener('online', clear)
    return () => window.removeEventListener('online', clear)
  }, [])

  const owner = state.own
  const running = state.entries.find((e) => !e.ended_at)
  const pause = running && openBreak(running)
  const today = toLocal(now).date
  const todays = state.entries.filter((e) => toLocal(e.started_at).date === today)
  const totals = sumTotals(todays, now)
  const askForEnd = owner && running && now - Date.parse(running.started_at) > LONG_RUNNING_MS && stillWorking !== running.id

  const act = async (action: StampAction) => {
    // Nach dem Wechsel der Knöpfe kurz sperren: der zweite Tipp eines Doppeltipps
    // soll nicht den Knopf treffen, der gerade an dieser Stelle erschienen ist.
    if (busy || Date.now() < lockedUntil.current) return
    if (!navigator.onLine) { setError('Kein Netz. Es wurde nicht gestempelt.'); return }
    setBusy(true); setError(''); setUnsure(false)
    try {
      setState(await stamp(action))
    } catch (e) {
      if (e instanceof NoConnection) {
        if (await refresh()) setError('Die Verbindung war kurz weg. Oben steht der aktuelle Stand vom Server.')
        else setUnsure(true)
      } else setError(messageOf(e))
    }
    lockedUntil.current = Date.now() + 700
    setBusy(false)
  }

  const clock = !running ? null : fmtClock(pause ? now - Date.parse(pause.started_at) : liveWorkMs(running, now))
  const [clockMain, clockSeconds] = clock ? [clock.slice(0, clock.lastIndexOf(':')), clock.slice(clock.lastIndexOf(':'))] : [fmtDuration(totals.work), '']
  const status = !running
    ? { text: 'Nicht gestartet', pill: 'bg-[#e9edea] text-[#3f4943]', dot: 'bg-faint' }
    : pause
      ? { text: 'Pause', pill: 'bg-white text-green-dark ring-[1.5px] ring-green ring-inset', dot: 'border-2 border-green' }
      : { text: 'Arbeitet', pill: 'bg-[#dcf0e3] text-green-dark', dot: 'bg-green pulse-dot' }
  return (
    <>
      <div className="flex-1 space-y-6">
        <Title sub={`${owner ? '' : `${state.name} · `}${fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}`} aside={<AppMark />}>Heute</Title>

        <section aria-label="Status und Uhr" className="space-y-3.5 rounded-[28px] bg-card p-5">
          <p role="status" className={`inline-flex items-center gap-2 rounded-full py-1.5 pr-3 pl-2.5 text-[13px] font-semibold ${status.pill}`}>
            <span aria-hidden className={`size-2 rounded-full ${status.dot}`} />
            {status.text}
          </p>
          <div>
            <p className="text-[13px] font-medium text-muted">
              {!running ? 'Heute gearbeitet' : pause ? `Pause läuft seit ${fmtTime(pause.started_at, today)}` : 'Arbeitszeit dieses Eintrags'}
            </p>
            <p className="mt-0.5 flex items-baseline">
              <span className="text-[clamp(3.5rem,18vw,4.5rem)] leading-none font-semibold tracking-[-0.04em]">{clockMain}</span>
              {clockSeconds && <span className="text-[30px] font-normal tracking-[-0.02em] text-faint">{clockSeconds}</span>}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-2">
            <div><dt className="text-xs text-muted">{running ? 'Beginn' : 'Erster Beginn'}</dt><dd className="mt-0.5 text-base font-medium">{running ? fmtTime(running.started_at, today) : todays[0] ? fmtTime(todays[0].started_at, today) : '–'}</dd></div>
            <div><dt className="text-xs text-muted">{running ? 'Pausen' : 'Pausen heute'}</dt><dd className="mt-0.5 text-base font-medium">{fmtDuration(running ? entryTotals(running, now).pause : totals.pause)}</dd></div>
            {running
              ? <div><dt className="text-xs text-muted">Tag gesamt</dt><dd className="mt-0.5 text-base font-semibold text-green">{fmtDuration(totals.work)}</dd></div>
              : <div><dt className="text-xs text-muted">Einträge</dt><dd className="mt-0.5 text-base font-medium">{todays.length}</dd></div>}
          </dl>
          <DayLine entries={todays} today={today} now={now} />
        </section>

        {!owner && (
          <p className="flex items-center gap-2.5 rounded-[18px] border-[1.5px] border-dashed border-[#c9d2cc] px-4 py-3.5 text-sm text-[#3f4943]">
            <Icon size={20} className="shrink-0 text-muted"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Icon>
            <span><strong className="font-semibold">Nur Ansicht.</strong> Das sind die Zeiten von {state.name}. Ändern kann nur {state.name}.</span>
          </p>
        )}

        {todays.length > 0 && (
          <section aria-label="Einträge heute" className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[17px] font-semibold">Einträge</h2>
              {running && <p className="text-[13px] text-muted">Tagessumme <span className="font-semibold text-ink">{fmtDuration(totals.work)}</span></p>}
            </div>
            {[...todays].reverse().map((e) => <EntryRow key={e.id} entry={e} now={now} onEdit={owner ? onEdit : undefined} />)}
          </section>
        )}
        {running && !todays.includes(running) && (
          <section className="space-y-2.5">
            <h2 className="text-[17px] font-semibold">Läuft seit {fmtDay(toLocal(running.started_at).date)}</h2>
            <EntryRow entry={running} now={now} onEdit={owner ? onEdit : undefined} />
          </section>
        )}
      </div>

      {owner && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-5 space-y-3 bg-white px-5 pt-3 pb-4">
          <ErrorText>{error || (unsure && stale && 'Nicht gestempelt, soweit bekannt. Bitte prüfen, sobald die Verbindung wieder da ist.')}</ErrorText>
          {askForEnd ? (
            <LongRunning entry={running} now={now} onDone={refresh}
              onStillWorking={() => { localStorage.setItem('still-working', running.id); setStillWorking(running.id) }} />
          ) : (
            <>
              <div className="flex gap-3">
                {!running && <Button className="min-h-16 rounded-[20px] text-lg" onClick={() => act('start')} disabled={busy}>{play}Beginn</Button>}
                {running && !pause && <Button className="min-h-16 rounded-[20px]" variant="outline" onClick={() => act('break_start')} disabled={busy}>{pauseIcon}Pause starten</Button>}
                {pause && <Button className="min-h-16 rounded-[20px]" onClick={() => act('break_end')} disabled={busy}>{play}Pause beenden</Button>}
                {running && <Button className="min-h-16 rounded-[20px]" variant="danger" onClick={() => act('stop')} disabled={busy}>{stopIcon}Stopp</Button>}
              </div>
              {pause && <p className="text-right text-xs text-muted">Stopp beendet auch die Pause</p>}
            </>
          )}
        </div>
      )}
    </>
  )
}

const play = <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>
const pauseIcon = <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
const stopIcon = <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5" /></svg>

/** Zeitstrahl des Tages: Arbeit grün, Pausen hellgrün. */
function DayLine({ entries, today, now }: { entries: Entry[]; today: string; now: number }) {
  const hour = (t: string | number) => {
    const l = toLocal(t)
    if (l.date > today) return 24
    if (l.date < today) return 0
    const [h, m] = l.time.split(':').map(Number)
    return h + m / 60
  }
  const first = Math.min(6, ...entries.map((e) => Math.floor(hour(e.started_at))))
  const span = 24 - first
  const pos = (from: number, to: number) => ({ left: `${((from - first) / span) * 100}%`, width: `${Math.max(0.6, ((to - from) / span) * 100)}%` })
  const marks = [first, first + span / 3, first + (2 * span) / 3, 24].map((h) => String(Math.round(h)).padStart(2, '0'))
  return (
    <div aria-hidden>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-line">
        {entries.map((e) => {
          const end = e.ended_at ?? now
          return (
            <span key={e.id}>
              <span className="absolute inset-y-0 bg-green" style={pos(hour(e.started_at), hour(end))} />
              {e.breaks.map((b) => <span key={b.started_at} className="absolute inset-y-0 bg-green-mid" style={pos(hour(b.started_at), hour(b.ended_at ?? end))} />)}
            </span>
          )
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted">{marks.map((m, i) => <span key={i}>{m}</span>)}</div>
    </div>
  )
}

function LongRunning({ entry, now, onDone, onStillWorking }:
  { entry: Entry; now: number; onDone: () => Promise<boolean>; onStillWorking: () => void }) {
  const [date, setDate] = useState(() => toLocal(entry.started_at).date)
  const [time, setTime] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError('')
    try {
      const ended_at = resolve({ date, time }, entry.started_at)
      if (Date.parse(ended_at) < Date.parse(entry.started_at)) throw new Error('Das Ende muss nach dem Beginn liegen.')
      await saveEntry(entry, { started_at: entry.started_at, ended_at, note: entry.note, breaks: clipBreaks(entry.breaks, ended_at) })
      await onDone()
    } catch (e) { setError(messageOf(e)); setBusy(false) }
  }
  return (
    <Card>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save() }}>
        <p className="font-semibold">Der Eintrag läuft seit {Math.floor((now - Date.parse(entry.started_at)) / 3_600_000)} Stunden. Wann war wirklich Schluss?</p>
        <div className="grid grid-cols-[3fr_2fr] gap-3">
          <Field label="Ende, Datum" type="date" required max={toLocal(serverNow()).date} value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="Uhrzeit" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-3">
          <Button variant="outline" onClick={onStillWorking} disabled={busy}>Läuft noch</Button>
          <Button type="submit" disabled={busy}>Speichern</Button>
        </div>
      </form>
    </Card>
  )
}
