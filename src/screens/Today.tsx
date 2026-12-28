import { useEffect, useRef, useState } from 'react'
import { NoConnection, saveEntry, serverNow, stamp, type StampAction, type State } from '../lib/api'
import {
  clipBreaks, entryTotals, fmtClock, fmtDay, fmtDuration, fmtTime, liveWorkMs, LONG_RUNNING_MS, openBreak, sumTotals, toLocal, type Entry,
} from '../lib/time'
import { resolve } from '../ui/Editor'
import { EntryRow, TotalsLine } from '../ui/EntryRow'
import { Button, Card, ErrorText, Field, messageOf, useNow } from '../ui/kit'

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

  const owner = state.role === 'owner'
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

  const status = !running ? 'Nicht gestartet' : pause ? 'Pause' : 'Arbeitet'
  return (
    <>
      <div className="flex-1 space-y-8">
        <header className="pt-4 text-center">
          <p className="text-muted">{fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <p role="status" className={`mt-6 inline-flex items-center gap-2 text-lg font-semibold ${running && !pause ? 'text-green' : ''}`}>
            <span aria-hidden className={`size-3 rounded-full ${!running ? 'bg-[#8b948d]' : pause ? 'border-2 border-green' : 'bg-green'}`} />
            {status}
          </p>
          <p className="mt-1 text-[clamp(3.5rem,19vw,5.5rem)] leading-none font-bold tracking-tight">
            {!running ? `${fmtDuration(totals.work)}` : fmtClock(pause ? now - Date.parse(pause.started_at) : liveWorkMs(running, now))}
          </p>
          <p className="mt-3 text-muted">
            {!running ? 'Stunden heute gearbeitet'
              : pause ? `Pause seit ${fmtTime(pause.started_at, today)}, gearbeitet ${fmtDuration(entryTotals(running, now).work)} h`
                : `Beginn ${fmtTime(running.started_at, today)}`}
          </p>
        </header>

        {todays.length > 0 && (
          <section className="space-y-3">
            <TotalsLine label="Heute" {...totals} />
            {todays.map((e) => <EntryRow key={e.id} entry={e} now={now} onEdit={owner ? onEdit : undefined} />)}
          </section>
        )}
        {running && !todays.includes(running) && (
          <section className="space-y-3">
            <h2 className="font-semibold">Läuft seit {fmtDay(toLocal(running.started_at).date)}</h2>
            <EntryRow entry={running} now={now} onEdit={owner ? onEdit : undefined} />
          </section>
        )}
      </div>

      {owner && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-5 space-y-3 bg-white px-5 pt-3 pb-4">
          <ErrorText>{error || (unsure && stale && 'Nicht gestempelt, soweit bekannt. Bitte prüfen, sobald die Verbindung wieder da ist.')}</ErrorText>
          {askForEnd ? (
            <LongRunning entry={running} now={now} onDone={refresh}
              onStillWorking={() => { localStorage.setItem('still-working', running.id); setStillWorking(running.id) }} />
          ) : (
            <div className="flex gap-3">
              {!running && <Button className="min-h-16" onClick={() => act('start')} disabled={busy}>Beginn</Button>}
              {running && !pause && <Button className="min-h-16" variant="outline" onClick={() => act('break_start')} disabled={busy}>Pause starten</Button>}
              {pause && <Button className="min-h-16" onClick={() => act('break_end')} disabled={busy}>Pause beenden</Button>}
              {running && <Button className="min-h-16" variant="danger" onClick={() => act('stop')} disabled={busy}>Stopp</Button>}
            </div>
          )}
        </div>
      )}
    </>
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
