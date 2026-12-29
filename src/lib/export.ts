import type { Workbook } from 'exceljs'
import { daysIn, entryTotals, fmtDay, groupByDay, sumTotals, toLocal, type Entry, type Range } from './time'

const DURATION = '[h]:mm'
const minutes = (n: number) => n / 1440
const excelDate = (d: string) => new Date(`${d}T00:00:00Z`)
const clock = (time: string) => { const [h, m] = time.split(':').map(Number); return minutes(h * 60 + m) }
const weekdayName = (d: string) => fmtDay(d, { weekday: 'long' })

export async function buildWorkbook(entries: Entry[], range: Range, now: number): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const byDay = groupByDay(entries)

  const a = wb.addWorksheet('Einträge', { views: [{ state: 'frozen', ySplit: 1 }] })
  a.columns = [
    { header: 'Datum', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
    { header: 'Wochentag', width: 12 },
    { header: 'Beginn', width: 9, style: { numFmt: 'hh:mm' } },
    { header: 'Ende', width: 9, style: { numFmt: 'hh:mm' } },
    { header: 'Pausen', width: 28, style: { alignment: { wrapText: true, vertical: 'top' } } },
    { header: 'Pausendauer', width: 13, style: { numFmt: DURATION } },
    { header: 'Arbeitszeit', width: 13, style: { numFmt: DURATION } },
    { header: 'Notiz', width: 40, style: { alignment: { wrapText: true, vertical: 'top' } } },
    { header: 'Geändert', width: 14 },
  ]
  for (const [day, list] of byDay) {
    for (const e of list) {
      const t = entryTotals(e, now)
      a.addRow([
        excelDate(day), weekdayName(day), clock(toLocal(e.started_at).time),
        e.ended_at ? clock(toLocal(e.ended_at).time) : 'läuft',
        e.breaks.map((b) => `${toLocal(b.started_at).time}–${b.ended_at ? toLocal(b.ended_at).time : 'läuft'}`).join(', '),
        minutes(t.pause), minutes(t.work), e.note,
        [e.is_manual && 'nachgetragen', e.is_edited && 'geändert'].filter(Boolean).join(', '),
      ])
    }
  }

  const s = wb.addWorksheet('Tagessummen', { views: [{ state: 'frozen', ySplit: 1 }] })
  s.columns = [
    { header: 'Datum', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
    { header: 'Wochentag', width: 12 },
    { header: 'Pausen', width: 13, style: { numFmt: DURATION } },
    { header: 'Arbeitszeit', width: 13, style: { numFmt: DURATION } },
  ]
  for (const day of daysIn(range)) {
    const t = sumTotals(byDay.get(day) ?? [], now)
    s.addRow([excelDate(day), weekdayName(day), minutes(t.pause), minutes(t.work)])
  }
  const last = s.rowCount
  const total = sumTotals(entries, now)
  const row = s.addRow(['Gesamt', '',
    { formula: `SUM(C2:C${last})`, result: minutes(total.pause) },
    { formula: `SUM(D2:D${last})`, result: minutes(total.work) }])
  row.font = { bold: true }
  row.border = { top: { style: 'thin' } }
  for (const sheet of [a, s]) sheet.getRow(1).font = { bold: true }
  return wb
}

/** person: Name im Dateinamen, wenn es nicht die eigenen Zeiten sind. */
export async function buildFile(entries: Entry[], range: Range, now: number, person?: string): Promise<File> {
  const buffer = await (await buildWorkbook(entries, range, now)).xlsx.writeBuffer()
  const who = person ? `_${person.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}` : ''
  return new File([buffer as ArrayBuffer], `Arbeitszeiten${who}_${range.from}_bis_${range.to}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
