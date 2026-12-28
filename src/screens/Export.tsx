import { useEffect, useState } from 'react'
import { getEntries, serverNow } from '../lib/api'
import { buildFile } from '../lib/export'
import { addDays, rangeOf, sumTotals, toLocal, type Range, type Totals } from '../lib/time'
import { TotalsLine } from '../ui/EntryRow'
import { Button, Card, ErrorText, Field, messageOf, Segments, Title } from '../ui/kit'

type Period = 'current' | 'last' | 'custom'

export function Export() {
  const today = toLocal(serverNow()).date
  const month = rangeOf('month', today)
  const [period, setPeriod] = useState<Period>('current')
  const [custom, setCustom] = useState<Range>({ from: month.from, to: today })
  const [ready, setReady] = useState<{ file: File; totals: Totals; count: number } | null>(null)
  const [error, setError] = useState('')

  const { from, to } = period === 'current' ? { from: month.from, to: today }
    : period === 'last' ? rangeOf('month', addDays(month.from, -1)) : custom

  // Die Datei wird vorab gebaut: Teilen ist nur direkt nach einem Tipp erlaubt.
  useEffect(() => {
    let active = true
    setReady(null); setError('')
    if (!from || !to) return
    if (from > to) { setError('Das Ende des Zeitraums liegt vor dem Anfang.'); return }
    getEntries(from, to).then(async (entries) => {
      const now = serverNow()
      const file = await buildFile(entries, { from, to }, now)
      if (active) setReady({ file, totals: sumTotals(entries, now), count: entries.length })
    }).catch((e) => active && setError(messageOf(e)))
    return () => { active = false }
  }, [from, to])

  const download = () => {
    const url = URL.createObjectURL(ready!.file)
    const a = Object.assign(document.createElement('a'), { href: url, download: ready!.file.name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  const share = () => navigator.share({ files: [ready!.file] }).catch((e) => {
    if (e.name !== 'AbortError') setError('Teilen hat nicht geklappt. Bitte die Datei herunterladen.')
  })
  const canShare = ready ? navigator.canShare?.({ files: [ready.file] }) : 'share' in navigator

  return (
    <div className="space-y-5">
      <Title>Export</Title>
      <Segments label="Zeitraum" value={period} onChange={setPeriod}
        options={[['current', 'Dieser Monat'], ['last', 'Letzter Monat'], ['custom', 'Frei']]} />
      {period === 'custom' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Von" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
          <Field label="Bis" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      {!error && (
        <Card>
          {ready
            ? <><TotalsLine label="Arbeitszeit" {...ready.totals} />
                <p className="mt-3 text-sm text-muted">{ready.count === 1 ? '1 Eintrag' : `${ready.count} Einträge`}</p></>
            : <p className="py-4 text-center text-muted">Datei wird vorbereitet …</p>}
        </Card>
      )}
      <Button onClick={download} disabled={!ready}>Excel herunterladen</Button>
      {canShare && <Button variant="outline" onClick={share} disabled={!ready}>Excel teilen</Button>}
    </div>
  )
}
