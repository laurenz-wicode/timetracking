import { useEffect, useState } from 'react'
import { getEntries } from '../lib/api'
import { daysIn, fmtDay, fmtDuration, groupByDay, isoWeek, rangeOf, shiftRange, sumTotals, toLocal, weekday, type Entry, type View } from '../lib/time'
import { EntryRow, TotalsLine } from '../ui/EntryRow'
import { ErrorText, Icon, messageOf, Segments, Title, useNow } from '../ui/kit'

export function History({ owner, user, person, version, onEdit, onAdd }: {
  owner: boolean; user: string | null; person?: string; version: number; onEdit: (e: Entry) => void; onAdd: (day: string) => void
}) {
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
    getEntries(from, to, user).then((e) => active && setEntries(e), (e) => { if (active) { setEntries(null); setError(messageOf(e)) } })
    return () => { active = false }
  }, [from, to, version, user])

  const move = (d: string) => { setEntries(null); setDay(d > today ? today : d) }
  const arrow = 'grid size-11 shrink-0 place-items-center rounded-full border border-line bg-white text-ink disabled:text-[#c9d2cc]'
  const byDay = entries ? groupByDay(entries) : new Map<string, Entry[]>()
  const perDay = daysIn({ from, to }).map((d) => ({ d, work: sumTotals(byDay.get(d) ?? [], now).work }))
  const workDays = perDay.filter((x) => x.work > 0).length
  return (
    <div className="space-y-4">
      <Title sub={person ? `Zeiten von ${person}` : undefined}>Verlauf</Title>
      <Segments label="Ansicht" value={view} onChange={(v) => { setEntries(null); setView(v) }} options={[['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat']]} />
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={arrow} aria-label="Zurück" onClick={() => move(shiftRange(view, day, -1))}><Chevron left /></button>
        <div aria-live="polite" className="text-center">
          <p className="font-semibold">{periodTitle(view, day)}</p>
          <p className="text-[13px] text-muted">{periodSub(view, day, workDays)}</p>
        </div>
        <button type="button" className={arrow} aria-label="Weiter" disabled={to >= today} onClick={() => move(shiftRange(view, day, 1))}><Chevron /></button>
      </div>
      <ErrorText>{error}</ErrorText>
      {entries && (
        <section aria-label="Summen" className="rounded-3xl bg-card p-5">
          <TotalsLine label="Arbeitszeit" {...sumTotals(entries, now)} />
          {view === 'week' && <WeekBars days={perDay} today={today} />}
          {view === 'month' && <MonthGrid days={perDay} today={today} />}
        </section>
      )}
      {!entries && !error && <p className="py-8 text-center text-muted">Lädt …</p>}
      {entries?.length === 0 && <p className="py-8 text-center text-muted">Keine Einträge in diesem Zeitraum.</p>}
      {entries && entries.length > 0 && <h2 className="pt-2 text-[17px] font-semibold">Tage</h2>}
      {entries && [...byDay].reverse().map(([d, list]) => (
        <section key={d} aria-label={fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' })} className="space-y-2">
          <div className="flex items-baseline justify-between gap-3 px-1">
            <h3 className="text-[15px] font-semibold">{fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' })}</h3>
            <span className="text-[15px] font-semibold">{fmtDuration(sumTotals(list, now).work)}</span>
          </div>
          {list.map((e) => <EntryRow key={e.id} entry={e} now={now} onEdit={owner ? onEdit : undefined} />)}
        </section>
      ))}
      {owner && <div className="h-16" />}
      {owner && (
        <button type="button" onClick={() => onAdd(view === 'day' ? day : today)}
          className="fixed right-[max(1.25rem,calc(50%-14rem+1.25rem))] bottom-[calc(5.5rem+env(safe-area-inset-bottom))] flex h-14 items-center gap-2 rounded-full bg-green pr-[22px] pl-[18px] text-base font-semibold text-white shadow-[0_8px_24px_rgb(21_128_61/0.28)] active:opacity-80">
          <Icon size={20} strokeWidth={2.4}><path d="M12 5v14M5 12h14" /></Icon>Nachtragen
        </button>
      )}
    </div>
  )
}

const periodTitle = (view: View, d: string) =>
  view === 'week' ? `KW ${isoWeek(d)}` : view === 'month' ? fmtDay(d, { month: 'long', year: 'numeric' }) : fmtDay(d, { weekday: 'long' })

function periodSub(view: View, d: string, workDays: number) {
  const { from, to } = rangeOf(view, d)
  if (view === 'day') return fmtDay(d, { day: 'numeric', month: 'long', year: 'numeric' })
  if (view === 'week') return `${fmtDay(from, { day: 'numeric', month: 'short' })} – ${fmtDay(to, { day: 'numeric', month: 'short' })}`
  return workDays === 1 ? '1 Arbeitstag' : `${workDays} Arbeitstage`
}

function WeekBars({ days, today }: { days: { d: string; work: number }[]; today: string }) {
  const max = Math.max(600, ...days.map((x) => x.work))
  return (
    <div role="img" aria-label="Arbeitszeit pro Tag" className="mt-4 grid h-[120px] grid-cols-7 items-end gap-2.5">
      {days.map(({ d, work }) => (
        <div key={d} className="flex h-full flex-col items-center justify-end gap-1.5">
          <span className="text-[10px] text-muted">{work ? fmtDuration(work) : '–'}</span>
          <span className={`w-full rounded-[7px] ${work ? 'bg-green' : 'bg-[#dce2de]'}`} style={{ height: Math.max(4, Math.round((work / max) * 78)) }} />
          <span className={`text-xs ${d === today ? 'font-bold text-ink' : work ? 'font-semibold text-[#3f4943]' : 'text-muted'}`}>{fmtDay(d, { weekday: 'short' }).slice(0, 2)}</span>
        </div>
      ))}
    </div>
  )
}

function MonthGrid({ days, today }: { days: { d: string; work: number }[]; today: string }) {
  const lead = weekday(days[0].d) - 1
  return (
    <div className="mt-4 grid grid-cols-7 gap-[5px]">
      {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => <span key={w} className="text-center text-[11px] font-semibold text-muted">{w}</span>)}
      {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
      {days.map(({ d, work }) => {
        const future = d > today
        const tone = future ? 'bg-white text-muted ring-1 ring-line ring-inset'
          : work >= 480 ? 'bg-green text-white' : work >= 360 ? 'bg-[#4da569] text-white' : work > 0 ? 'bg-green-mid text-ink' : 'bg-[#f0f2f0] text-ink'
        return (
          <span key={d} className={`flex h-10 flex-col items-center justify-center rounded-[9px] ${tone} ${d === today ? 'ring-2 ring-ink ring-inset' : ''}`}>
            <span className="text-xs font-semibold">{Number(d.slice(8))}</span>
            {!future && work > 0 && <span className="text-[9px] leading-none">{fmtDuration(work)}</span>}
          </span>
        )
      })}
    </div>
  )
}

const Chevron = ({ left }: { left?: boolean }) => (
  <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={left ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
)
