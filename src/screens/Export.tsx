import { useEffect, useState } from 'react'
import { getEntries, serverNow } from '../lib/api'
import { buildFile } from '../lib/export'
import { addDays, fmtDay, rangeOf, sumTotals, toLocal, type Range, type Totals } from '../lib/time'
import { TotalsLine } from '../ui/EntryRow'
import { Button, ErrorText, Field, Icon, messageOf, Title } from '../ui/kit'

type Period = 'current' | 'last' | 'custom'

export function Export({ user, person }: { user: string | null; person?: string }) {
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
    getEntries(from, to, user).then(async (entries) => {
      const now = serverNow()
      const file = await buildFile(entries, { from, to }, now, person)
      if (active) setReady({ file, totals: sumTotals(entries, now), count: entries.length })
    }).catch((e) => active && setError(messageOf(e)))
    return () => { active = false }
  }, [from, to, user, person])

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

  const fmtMonth = (d: string) => fmtDay(d, { month: 'long', year: 'numeric' })
  const options: [Period, string, string][] = [
    ['current', 'Aktueller Monat', fmtMonth(month.from)],
    ['last', 'Letzter Monat', fmtMonth(addDays(month.from, -1))],
    ['custom', 'Frei wählen', 'Von – bis'],
  ]
  return (
    <div className="space-y-5">
      <Title sub={person ? `Zeiten von ${person}` : undefined}>Export</Title>
      <section aria-labelledby="period-title" className="space-y-2">
        <h2 id="period-title" className="text-base font-semibold">Zeitraum</h2>
        <div role="radiogroup" aria-labelledby="period-title" className="space-y-2">
          {options.map(([id, title, sub]) => {
            const on = period === id
            return (
              <button key={id} type="button" role="radio" aria-checked={on} onClick={() => setPeriod(id)}
                className={`flex min-h-15 w-full items-center gap-3.5 rounded-2xl px-4 py-2.5 text-left ${on ? 'bg-white ring-2 ring-green ring-inset' : 'bg-card'}`}>
                <span aria-hidden className={`flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-green' : 'border-[#a3ada7]'}`}>
                  {on && <span className="size-2.5 rounded-full bg-green" />}
                </span>
                <span><span className="block text-base font-semibold">{title}</span><span className="block text-[13px] text-muted">{sub}</span></span>
              </button>
            )
          })}
        </div>
        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Field label="Von" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <Field label="Bis" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </div>
        )}
      </section>
      <ErrorText>{error}</ErrorText>
      {!error && (
        <section aria-label="Vorschau" className="rounded-[22px] bg-card p-4">
          {ready ? (
            <>
              <div className="flex items-center gap-3">
                <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-green text-white">
                  <Icon><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M4 9h16M4 15h16M10 9v12" /></Icon>
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{ready.file.name}</p>
                  <p className="text-[13px] text-muted">{ready.count === 1 ? '1 Eintrag' : `${ready.count} Einträge`}</p>
                </div>
              </div>
              <div className="mt-4"><TotalsLine label="Arbeitszeit" {...ready.totals} /></div>
              <div className="mt-4 flex flex-wrap gap-1.5 text-xs font-semibold">
                <span className="rounded-lg bg-white px-2.5 py-1 ring-1 ring-line ring-inset">Blatt „Einträge“</span>
                <span className="rounded-lg bg-white px-2.5 py-1 ring-1 ring-line ring-inset">Blatt „Tagessummen“</span>
              </div>
              <p className="mt-2 text-xs leading-[17px] text-muted">Dauern als echte Excel-Zeitwerte im Format [h]:mm.</p>
            </>
          ) : <p className="py-4 text-center text-muted">Datei wird vorbereitet …</p>}
        </section>
      )}
      <div className={`grid gap-2.5 ${canShare ? 'grid-cols-[1fr_auto]' : ''}`}>
        <Button onClick={download} disabled={!ready}>
          <Icon size={20} strokeWidth={2.2}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></Icon>Herunterladen
        </Button>
        {canShare && (
          <Button variant="outline" className="px-5" onClick={share} disabled={!ready}>
            <Icon size={18} strokeWidth={2.2}><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></Icon>Teilen
          </Button>
        )}
      </div>
    </div>
  )
}
