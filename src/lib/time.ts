// Alle Zeiten sind UTC-Zeitpunkte, angezeigt wird Europe/Berlin.
// Summen rechnen auf volle Minuten: Dauer = angezeigtes Ende − angezeigter Beginn.
// So passen Anzeige, Summen und Excel immer zusammen. Weil mit echten Zeitpunkten
// gerechnet wird, stimmt die Dauer auch bei der Sommerzeitumstellung.

export type Break = { started_at: string; ended_at: string | null }
export type Entry = {
  id: string
  started_at: string
  ended_at: string | null
  note: string
  is_edited: boolean
  is_manual: boolean
  updated_at: string
  breaks: Break[]
}
export type Totals = { work: number; pause: number }

const MINUTE = 60_000
const DAY = 86_400_000
export const LONG_RUNNING_MS = 12 * 60 * MINUTE

const berlin = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
})

const ms = (t: string | number) => (typeof t === 'number' ? t : Date.parse(t))
const floorMinute = (t: string | number) => Math.floor(ms(t) / MINUTE)

/** Zeitpunkt → Datum und Uhrzeit in Berlin. */
export function toLocal(t: string | number): { date: string; time: string } {
  const p = Object.fromEntries(berlin.formatToParts(ms(t)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

/**
 * Datum und Uhrzeit in Berlin → mögliche Zeitpunkte. Normalerweise genau einer,
 * in der doppelten Stunde im Herbst zwei, in der fehlenden im Frühjahr keiner.
 */
export function fromLocal(date: string, time: string): string[] {
  const wall = Date.parse(`${date}T${time}:00Z`)
  if (Number.isNaN(wall)) return []
  return [2, 1]
    .map((offset) => wall - offset * 60 * MINUTE)
    .filter((t) => { const l = toLocal(t); return l.date === date && l.time === time })
    .map((t) => new Date(t).toISOString())
}

/** Summen in Minuten. Laufendes zählt bis `now`. */
export function entryTotals(e: Pick<Entry, 'started_at' | 'ended_at' | 'breaks'>, now: number): Totals {
  const end = floorMinute(e.ended_at ?? now)
  const pause = e.breaks.reduce(
    (sum, b) => sum + Math.max(0, floorMinute(b.ended_at ?? e.ended_at ?? now) - floorMinute(b.started_at)), 0)
  return { work: Math.max(0, end - floorMinute(e.started_at) - pause), pause }
}

export function sumTotals(entries: Entry[], now: number): Totals {
  return entries.reduce((s, e) => {
    const t = entryTotals(e, now)
    return { work: s.work + t.work, pause: s.pause + t.pause }
  }, { work: 0, pause: 0 })
}

/** Sekundengenaue Arbeitszeit eines laufenden Eintrags, nur für die große Uhr. */
export function liveWorkMs(e: Entry, now: number): number {
  const pause = e.breaks.reduce((s, b) => s + (b.ended_at ? ms(b.ended_at) : now) - ms(b.started_at), 0)
  return Math.max(0, now - ms(e.started_at) - pause)
}

export const openBreak = (e: Entry) => e.breaks.find((b) => !b.ended_at)

/** Kürzt Pausen auf ein neues Ende; spätere Pausen entfallen. */
export function clipBreaks(breaks: Break[], end: string): Break[] {
  return breaks
    .filter((b) => ms(b.started_at) < ms(end))
    .map((b) => ({ ...b, ended_at: !b.ended_at || ms(b.ended_at) > ms(end) ? end : b.ended_at }))
}

/** Ein Eintrag zählt zu dem Tag, an dem er begonnen hat. */
export function groupByDay(entries: Entry[]): Map<string, Entry[]> {
  const days = new Map<string, Entry[]>()
  for (const e of entries) {
    const { date } = toLocal(e.started_at)
    days.set(date, [...(days.get(date) ?? []), e])
  }
  return days
}

// Rechnen mit Kalendertagen "JJJJ-MM-TT", unabhängig von Zeitzonen --------------

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`)
const dayStr = (t: number) => new Date(t).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => dayStr(dayMs(d) + n * DAY)
/** 1 = Montag … 7 = Sonntag */
export const weekday = (d: string) => new Date(dayMs(d)).getUTCDay() || 7

export type Range = { from: string; to: string }
export type View = 'day' | 'week' | 'month'

export function rangeOf(view: View, d: string): Range {
  if (view === 'day') return { from: d, to: d }
  if (view === 'week') { const from = addDays(d, 1 - weekday(d)); return { from, to: addDays(from, 6) } }
  const [y, m] = d.split('-').map(Number)
  return { from: dayStr(Date.UTC(y, m - 1, 1)), to: dayStr(Date.UTC(y, m, 0)) }
}

export function shiftRange(view: View, d: string, dir: 1 | -1): string {
  const r = rangeOf(view, d)
  return dir === 1 ? addDays(r.to, 1) : addDays(r.from, -1)
}

export function daysIn({ from, to }: Range): string[] {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
  return days
}

export function isoWeek(d: string): number {
  const thursday = addDays(d, 4 - weekday(d))
  return 1 + Math.floor((dayMs(thursday) - dayMs(`${thursday.slice(0, 4)}-01-01`)) / (7 * DAY))
}

// Anzeige -----------------------------------------------------------------------

export const fmtDuration = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`

export function fmtClock(t: number) {
  const s = Math.max(0, Math.floor(t / 1000))
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':')
}

export const fmtDay = (d: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat('de-DE', { ...options, timeZone: 'UTC' }).format(dayMs(d))

/** Uhrzeit; an einem anderen Tag als `day` mit Datum. */
export function fmtTime(t: string, day?: string) {
  const l = toLocal(t)
  return day && l.date !== day ? `${l.time} (${fmtDay(l.date, { day: 'numeric', month: 'numeric' })})` : l.time
}

export function fmtRange(view: View, d: string) {
  const { from, to } = rangeOf(view, d)
  if (view === 'day') return fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (view === 'month') return fmtDay(d, { month: 'long', year: 'numeric' })
  return `KW ${isoWeek(d)}, ${fmtDay(from, { day: 'numeric', month: 'short' })} – ${fmtDay(to, { day: 'numeric', month: 'short', year: 'numeric' })}`
}
