import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildFile } from '../src/lib/export'
import { sumTotals, type Entry } from '../src/lib/time'

const NOW = Date.parse('2026-05-10T12:00:00Z')
const e = (started_at: string, ended_at: string, breaks: [string, string][], extra: Partial<Entry> = {}): Entry => ({
  id: started_at, started_at, ended_at, note: '', is_edited: false, is_manual: false, updated_at: started_at,
  breaks: breaks.map(([s, x]) => ({ started_at: s, ended_at: x })), ...extra,
})

// ExcelJS liest Zeitwerte als Date zurück; hier wieder in Minuten umgerechnet.
const mins = (v: unknown) => (v instanceof Date ? v.getTime() / 86_400_000 + 25_569 : (v as number)) * 1440

it('schreibt eine lesbare Datei, deren Summen zur App passen', async () => {
  const entries = [
    e('2026-05-04T06:00:40Z', '2026-05-04T11:00Z', [['2026-05-04T08:00Z', '2026-05-04T08:15Z'], ['2026-05-04T10:00Z', '2026-05-04T10:30Z']], { note: '=1+1', is_edited: true }),
    e('2026-05-04T16:00Z', '2026-05-05T02:00Z', []),
    e('2026-05-06T04:00Z', '2026-05-06T22:30Z', [], { is_manual: true }),
  ]
  const file = await buildFile(entries, { from: '2026-05-04', to: '2026-05-08' }, NOW)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  expect(wb.worksheets.map((w) => w.name)).toEqual(['Einträge', 'Tagessummen'])

  const a = wb.getWorksheet('Einträge')!
  expect((a.getRow(1).values as string[]).slice(1)).toEqual(
    ['Datum', 'Wochentag', 'Beginn', 'Ende', 'Pausen', 'Pausendauer', 'Arbeitszeit', 'Notiz', 'Geändert'])
  expect(a.rowCount).toBe(4)
  const r = a.getRow(2)
  expect(r.getCell(1).value).toEqual(new Date('2026-05-04T00:00:00Z'))
  expect(r.getCell(2).value).toBe('Montag')
  expect(r.getCell(3).numFmt).toBe('hh:mm')
  expect(r.getCell(5).value).toBe('10:00–10:15, 12:00–12:30')
  expect(r.getCell(7).numFmt).toBe('[h]:mm')
  expect(mins(r.getCell(7).value)).toBeCloseTo(255)
  expect(r.getCell(8).value).toBe('=1+1') // Text, keine Formel
  expect(r.getCell(9).value).toBe('geändert')

  const s = wb.getWorksheet('Tagessummen')!
  expect(s.rowCount).toBe(7) // Kopf, 5 Tage, Gesamt
  const total = sumTotals(entries, NOW)
  const sum = (sheet: ExcelJS.Worksheet, col: number, from: number, to: number) => {
    let x = 0
    for (let i = from; i <= to; i++) x += mins(sheet.getRow(i).getCell(col).value)
    return x
  }
  expect(sum(s, 4, 2, 6)).toBeCloseTo(total.work)
  expect(sum(s, 3, 2, 6)).toBeCloseTo(total.pause)
  expect(sum(a, 7, 2, 4)).toBeCloseTo(total.work)
  const cell = s.getRow(7).getCell(4)
  expect(cell.formula).toBe('SUM(D2:D6)')
  expect(mins(cell.result)).toBeCloseTo(total.work)
  expect(cell.numFmt).toBe('[h]:mm')
  // In der Datei selbst steht eine echte Zahl, kein Text.
  const xml = await (await JSZip.loadAsync(await file.arrayBuffer())).file('xl/worksheets/sheet1.xml')!.async('string')
  const g2 = Number(/<c r="G2"[^>]*><v>([\d.]+)<\/v>/.exec(xml)?.[1])
  expect(g2 * 1440).toBeCloseTo(255)
})
