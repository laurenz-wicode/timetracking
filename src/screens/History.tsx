import { useEffect, useState } from 'react'
import { getEntries } from '../lib/api'
import { fmtDay, fmtDuration, fmtRange, groupByDay, rangeOf, shiftRange, sumTotals, toLocal, type Entry, type View } from '../lib/time'
import { EntryRow, TotalsLine } from '../ui/EntryRow'
import { Button, ErrorText, messageOf, Segments, Title, useNow } from '../ui/kit'

export function History({ owner, version, onEdit, onAdd }:
  { owner: boolean; version: number; onEdit: (e: Entry) => void; onAdd: (day: string) => void }) {
  const now = useNow(20_000)
  const today = toLocal(now).date
  const [view, setView] = useState<View>('week')
  const [day, setDay] = useState(today)
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState('')
  const { from, to } = rangeOf(view, day)

  useEffect(() => {
    let active = true
    setError('')
    getEntries(from, to).then((e) => active && setEntries(e), (e) => { if (active) { setEntries(null); setError(messageOf(e)) } })
    return () => { active = false }
  }, [from, to, version])

  const move = (d: string) => { setEntries(null); setDay(d > today ? today : d) }
  const arrow = 'grid size-14 shrink-0 place-items-center rounded-2xl text-green disabled:text-[#b9c0ba]'
  return (
    <div className="space-y-5">
      <Title>Verlauf</Title>
      <Segments label="Ansicht" value={view} onChange={(v) => { setEntries(null); setView(v) }} options={[['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat']]} />
      <div className="flex items-center justify-between">
        <button type="button" className={arrow} aria-label="Zurück" onClick={() => move(shiftRange(view, day, -1))}><Chevron left /></button>
        <p aria-live="polite" className="text-center font-semibold">{fmtRange(view, day)}</p>
        <button type="button" className={arrow} aria-label="Weiter" disabled={to >= today} onClick={() => move(shiftRange(view, day, 1))}><Chevron /></button>
      </div>
      <ErrorText>{error}</ErrorText>
      {entries && <TotalsLine label="Arbeitszeit" {...sumTotals(entries, now)} />}
      {owner && <Button variant="outline" onClick={() => onAdd(view === 'day' ? day : today)}>Eintrag nachtragen</Button>}
      {!entries && !error && <p className="py-8 text-center text-muted">Lädt …</p>}
      {entries?.length === 0 && <p className="py-8 text-center text-muted">Keine Einträge in diesem Zeitraum.</p>}
      {entries && [...groupByDay(entries)].reverse().map(([d, list]) => (
        <section key={d} className="space-y-2">
          <div className="flex justify-between gap-3">
            <h2 className="font-semibold">{fmtDay(d)}</h2>
            <span className="text-muted">{fmtDuration(sumTotals(list, now).work)} h</span>
          </div>
          {list.map((e) => <EntryRow key={e.id} entry={e} now={now} onEdit={owner ? onEdit : undefined} />)}
        </section>
      ))}
    </div>
  )
}

const Chevron = ({ left }: { left?: boolean }) => (
  <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={left ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
)
