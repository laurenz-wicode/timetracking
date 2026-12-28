import { useEffect, useRef, useState } from 'react'
import { deleteEntry, saveEntry, serverNow } from '../lib/api'
import { addDays, fromLocal, toLocal, type Break, type Entry } from '../lib/time'
import { Button, ErrorText, Field, Icon, messageOf } from './kit'

type Moment = { date: string; time: string; original?: string }
type BreakDraft = { key: number; start: Moment; end: Moment | null }

const toMoment = (iso: string): Moment => ({ ...toLocal(iso), original: iso })

/**
 * Eingabe → Zeitpunkt. Unveränderte Zeiten behalten ihre Sekunden. In der doppelten
 * Stunde im Herbst gilt die erste, außer das Ende läge damit vor `after`.
 */
export function resolve(m: Moment, after?: string): string {
  if (m.original) {
    const o = toLocal(m.original)
    if (o.date === m.date && o.time === m.time) return m.original
  }
  if (!m.date || !m.time) throw new Error('Bitte alle Zeiten ausfüllen.')
  const options = fromLocal(m.date, m.time)
  if (!options.length) throw new Error(`${m.time} Uhr gibt es an diesem Tag nicht (Umstellung auf Sommerzeit).`)
  return options.find((t) => !after || Date.parse(t) >= Date.parse(after)) ?? options[0]
}

export function Editor({ entry, day, onClose, onSaved }:
  { entry: Entry | null; day: string; onClose: () => void; onSaved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nextKey = useRef(100)
  const [start, setStart] = useState<Moment>(entry ? toMoment(entry.started_at) : { date: day, time: '' })
  const [end, setEnd] = useState<Moment | null>(
    entry ? (entry.ended_at ? toMoment(entry.ended_at) : null) : { date: day, time: '' })
  const [breaks, setBreaks] = useState<BreakDraft[]>(() =>
    (entry?.breaks ?? []).map((b, key) => ({ key, start: toMoment(b.started_at), end: b.ended_at ? toMoment(b.ended_at) : null })))
  const [note, setNote] = useState(entry?.note ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => { dialog.current?.showModal() }, [])

  const today = toLocal(serverNow()).date
  const running = Boolean(entry && !entry.ended_at)
  // Nur bei Einträgen über Mitternacht braucht eine Pause ein eigenes Datum.
  const oneDay = start.date === (end?.date ?? today)

  const changeStart = (date: string) => {
    if (date && end && end.date >= start.date) {
      const gap = Math.round((Date.parse(end.date) - Date.parse(start.date)) / 86_400_000)
      setEnd({ ...end, date: addDays(date, gap) })
    }
    setStart({ ...start, date })
  }
  const changeBreak = (key: number, part: 'start' | 'end', change: Partial<Moment>) =>
    setBreaks(breaks.map((b) => (b.key === key ? { ...b, [part]: { ...(b[part] as Moment), ...change } } : b)))

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true); setError('')
    try { await action(); onSaved() } catch (e) { setError(messageOf(e)); setBusy(false) }
  }
  const save = () => run(() => {
    const started_at = resolve(start)
    const ended_at = end && resolve(end, started_at)
    const day = (m: Moment) => (oneDay ? { ...m, date: start.date } : m)
    const list: Break[] = breaks.map((b) => {
      const s = resolve(day(b.start), started_at)
      return { started_at: s, ended_at: b.end && resolve(day(b.end), s) }
    })
    return saveEntry(entry, { started_at, ended_at, note: note.trim(), breaks: list })
  })

  return (
    <dialog ref={dialog} aria-labelledby="editor-title" onCancel={(e) => { e.preventDefault(); if (!busy) onClose() }}
      className="m-0 mt-auto max-h-[94dvh] w-full max-w-none overflow-y-auto rounded-t-[28px] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink sm:m-auto sm:max-w-md sm:rounded-[28px]">
      <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="flex items-center justify-between">
          <h2 id="editor-title" className="text-xl font-bold tracking-[-0.01em]">{entry ? 'Eintrag bearbeiten' : 'Eintrag nachtragen'}</h2>
          <button type="button" onClick={onClose} disabled={busy} className="-mr-2 min-h-12 px-2 font-semibold text-muted">Abbrechen</button>
        </div>

        <fieldset className="grid grid-cols-[3fr_2fr] gap-3">
          <Field label="Beginn, Datum" type="date" required max={today} value={start.date} onChange={(e) => changeStart(e.target.value)} />
          <Field label="Uhrzeit" type="time" required value={start.time} onChange={(e) => setStart({ ...start, time: e.target.value })} />
          {end && <>
            <Field label="Ende, Datum" type="date" required max={today} value={end.date} onChange={(e) => setEnd({ ...end, date: e.target.value })} />
            <Field label="Uhrzeit" type="time" required value={end.time} onChange={(e) => setEnd({ ...end, time: e.target.value })} />
          </>}
        </fieldset>
        {running && (end
          ? <button type="button" className="min-h-12 font-semibold text-green" onClick={() => setEnd(null)}>Doch weiterlaufen lassen</button>
          : <div className="flex items-center justify-between"><span>Der Eintrag läuft noch.</span>
              <button type="button" className="min-h-12 font-semibold text-green"
                onClick={() => {
                  setEnd({ date: today, time: '' })
                  setBreaks(breaks.map((b) => (b.end ? b : { ...b, end: { date: today, time: '' } })))
                }}>Ende eintragen</button></div>)}

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Pausen</h3>
          {breaks.map((b, i) => (
            <fieldset key={b.key} className="rounded-[20px] border-[1.5px] border-line p-3">
              <legend className="sr-only">Pause {i + 1}</legend>
              <div className="grid grid-cols-2 gap-3">
                {!oneDay && <Field label="Von, Datum" type="date" required value={b.start.date} onChange={(e) => changeBreak(b.key, 'start', { date: e.target.value })} />}
                <Field label="Von" type="time" required value={b.start.time} onChange={(e) => changeBreak(b.key, 'start', { time: e.target.value })} />
                {b.end
                  ? <>
                      {!oneDay && <Field label="Bis, Datum" type="date" required value={b.end.date} onChange={(e) => changeBreak(b.key, 'end', { date: e.target.value })} />}
                      <Field label="Bis" type="time" required value={b.end.time} onChange={(e) => changeBreak(b.key, 'end', { time: e.target.value })} />
                    </>
                  : <p className="self-end pb-4 text-muted">läuft noch</p>}
              </div>
              <button type="button" className="mt-1 flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-red" onClick={() => setBreaks(breaks.filter((x) => x.key !== b.key))}><Icon size={17}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Icon>Pause entfernen</button>
            </fieldset>
          ))}
          <Button variant="outline" className="border-[1.5px] border-dashed border-green-mid" onClick={() => setBreaks([...breaks, {
            key: nextKey.current++, start: { date: start.date, time: '' }, end: { date: start.date, time: '' },
          }])}><Icon size={18} strokeWidth={2.4}><path d="M12 5v14M5 12h14" /></Icon>Pause hinzufügen</Button>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-muted">Notiz (optional)</span>
          <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
            className="block w-full resize-none rounded-2xl border-[1.5px] border-line bg-card px-4 py-3.5 text-[17px] leading-[22px] focus:border-green focus:bg-white focus:outline-none" />
        </label>

        <ErrorText>{error}</ErrorText>
        {confirming && entry
          ? <div className="space-y-3 rounded-[20px] bg-red-soft p-4">
              <p className="font-semibold">Diesen Eintrag wirklich löschen?</p>
              <p className="text-sm text-[#3f4943]">Der vorherige Stand bleibt im Protokoll erhalten.</p>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>Behalten</Button>
                <Button variant="danger" onClick={() => run(() => deleteEntry(entry.id))} disabled={busy}>Löschen</Button>
              </div>
            </div>
          : <div className="space-y-2">
              <Button type="submit" disabled={busy}>{busy ? 'Speichert …' : 'Speichern'}</Button>
              {entry && <Button variant="dangerText" onClick={() => setConfirming(true)} disabled={busy}>Eintrag löschen</Button>}
            </div>}
      </form>
    </dialog>
  )
}
