import { describe, expect, it } from 'vitest'
import {
  clipBreaks, entryTotals, fmtClock, fmtDuration, fromLocal, groupByDay, isoWeek, liveWorkMs, rangeOf, shiftRange, sumTotals, toLocal,
  type Entry,
} from '../src/lib/time'

export const entry = (started_at: string, ended_at: string | null, breaks: [string, string | null][] = []): Entry => ({
  id: started_at, started_at, ended_at, note: '', is_edited: false, is_manual: false, updated_at: started_at,
  breaks: breaks.map(([s, e]) => ({ started_at: s, ended_at: e })),
})
const NOW = Date.parse('2026-05-04T20:00:00Z')

describe('Summen', () => {
  it('ein Tag mit zwei Einträgen und mehreren Pausen', () => {
    const day = [
      entry('2026-05-04T06:00Z', '2026-05-04T11:00Z', [['2026-05-04T08:00Z', '2026-05-04T08:15Z'], ['2026-05-04T10:00Z', '2026-05-04T10:30Z']]),
      entry('2026-05-04T16:00Z', '2026-05-04T18:20Z', [['2026-05-04T17:00Z', '2026-05-04T17:05Z']]),
    ]
    expect(sumTotals(day, NOW)).toEqual({ work: 255 + 135, pause: 50 })
  })
  it('passt mit Sekunden immer zu den angezeigten Uhrzeiten', () => {
    // angezeigt 08:00 bis 09:00, Pause 08:30 bis 08:31
    expect(entryTotals(entry('2026-05-04T06:00:59Z', '2026-05-04T07:00:01Z', [['2026-05-04T06:30:50Z', '2026-05-04T06:31:02Z']]), NOW))
      .toEqual({ work: 59, pause: 1 })
  })
  it('zählt Laufendes bis jetzt', () => {
    const e = entry('2026-05-04T18:00Z', null, [['2026-05-04T19:30Z', null]])
    expect(entryTotals(e, NOW)).toEqual({ work: 90, pause: 30 })
    expect(fmtClock(liveWorkMs(e, NOW))).toBe('1:30:00')
  })
  it('kürzt Pausen auf ein früheres Ende', () => {
    expect(clipBreaks([
      { started_at: '2026-05-04T08:00Z', ended_at: '2026-05-04T08:10Z' },
      { started_at: '2026-05-04T09:50Z', ended_at: null },
      { started_at: '2026-05-04T11:00Z', ended_at: '2026-05-04T11:10Z' },
    ], '2026-05-04T10:00Z')).toEqual([
      { started_at: '2026-05-04T08:00Z', ended_at: '2026-05-04T08:10Z' },
      { started_at: '2026-05-04T09:50Z', ended_at: '2026-05-04T10:00Z' },
    ])
  })
  it('formatiert Dauern über 24 Stunden', () => expect(fmtDuration(26 * 60 + 5)).toBe('26:05'))
})

describe('Mitternacht', () => {
  it('zählt ganz zum Tag des Beginns, auch wenn UTC schon oder noch ein anderer Tag ist', () => {
    const night = entry('2026-05-04T20:00Z', '2026-05-05T02:00Z')
    const afterMidnight = entry('2026-05-04T22:30Z', '2026-05-04T23:00Z')
    const days = groupByDay([night, afterMidnight])
    expect([...days.keys()]).toEqual(['2026-05-04', '2026-05-05'])
    expect(sumTotals(days.get('2026-05-04')!, NOW).work).toBe(360)
  })
})

describe('Sommerzeit', () => {
  it('Frühjahr: 22:00 bis 06:00 sind 7 Stunden', () => {
    const [s] = fromLocal('2026-03-28', '22:00'), [e] = fromLocal('2026-03-29', '06:00')
    expect(entryTotals(entry(s, e), NOW).work).toBe(7 * 60)
  })
  it('Herbst: 22:00 bis 06:00 sind 9 Stunden', () => {
    const [s] = fromLocal('2026-10-24', '22:00'), [e] = fromLocal('2026-10-25', '06:00')
    expect(entryTotals(entry(s, e), NOW).work).toBe(9 * 60)
  })
  it('kennt die fehlende und die doppelte Stunde', () => {
    expect(fromLocal('2026-03-29', '02:30')).toEqual([])
    expect(fromLocal('2026-10-25', '02:30')).toEqual(['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z'])
    expect(fromLocal('2026-07-01', '00:00')).toEqual(['2026-06-30T22:00:00.000Z'])
    expect(fromLocal('2026-07-01', '')).toEqual([])
    expect(toLocal('2026-06-30T22:00:00Z')).toEqual({ date: '2026-07-01', time: '00:00' })
  })
})

describe('Kalender', () => {
  it('Wochen, Monate und Kalenderwochen über Jahresgrenzen', () => {
    expect(rangeOf('week', '2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(isoWeek('2027-01-01')).toBe(53)
    expect(isoWeek('2027-01-04')).toBe(1)
    expect(rangeOf('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(shiftRange('month', '2026-03-31', -1)).toBe('2026-02-28')
  })
})
