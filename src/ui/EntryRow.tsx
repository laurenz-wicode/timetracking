import { entryTotals, fmtDuration, fmtTime, toLocal, type Entry } from '../lib/time'

export function EntryRow({ entry, now, onEdit }: { entry: Entry; now: number; onEdit?: (e: Entry) => void }) {
  const day = toLocal(entry.started_at).date
  const { work, pause } = entryTotals(entry, now)
  const marks = [entry.is_manual && 'nachgetragen', entry.is_edited && 'geändert'].filter(Boolean).join(', ')
  const content = (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[17px] font-semibold">
          {fmtTime(entry.started_at)} – {entry.ended_at ? fmtTime(entry.ended_at, day) : <span className="text-green">läuft</span>}
        </span>
        <span className="text-[17px] font-semibold">{fmtDuration(work)} h</span>
      </span>
      {(pause > 0 || marks) && (
        <span className="mt-1 flex justify-between gap-3 text-sm text-muted">
          <span>{pause > 0 && `Pause ${fmtDuration(pause)} h`}</span>
          <span>{marks}</span>
        </span>
      )}
      {entry.note && <span className="mt-1 block text-sm break-words whitespace-pre-line text-muted">{entry.note}</span>}
    </>
  )
  const box = 'block w-full rounded-2xl bg-card p-4 text-left'
  return onEdit
    ? <button type="button" className={`${box} active:opacity-70`} onClick={() => onEdit(entry)}>{content}<span className="sr-only"> Bearbeiten</span></button>
    : <div className={box}>{content}</div>
}

export function TotalsLine({ label, work, pause }: { label: string; work: number; pause: number }) {
  return (
    <dl className="flex items-end justify-between gap-4">
      <div><dt className="text-sm text-muted">{label}</dt><dd className="text-3xl font-bold">{fmtDuration(work)} h</dd></div>
      <div className="text-right"><dt className="text-sm text-muted">Pausen</dt><dd className="text-xl font-semibold">{fmtDuration(pause)} h</dd></div>
    </dl>
  )
}
