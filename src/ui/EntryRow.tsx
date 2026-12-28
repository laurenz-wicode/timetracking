import { entryTotals, fmtDuration, fmtTime, toLocal, type Entry } from '../lib/time'
import { Badge, Icon } from './kit'

export function EntryRow({ entry, now, onEdit }: { entry: Entry; now: number; onEdit?: (e: Entry) => void }) {
  const day = toLocal(entry.started_at).date
  const { work, pause } = entryTotals(entry, now)
  const running = !entry.ended_at
  const pauses = entry.breaks.length
  const meta = [pauses > 0 && `${pauses === 1 ? '1 Pause' : `${pauses} Pausen`} · ${fmtDuration(pause)}`].filter(Boolean).join(' · ')
  const content = (
    <span className="flex items-center gap-3.5">
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[15px] font-semibold">
            {fmtTime(entry.started_at)} – {running ? <span className="text-green">läuft</span> : fmtTime(entry.ended_at!, day)}
          </span>
          {entry.is_manual && <Badge>nachgetragen</Badge>}
          {entry.is_edited && <Badge>geändert</Badge>}
        </span>
        {(entry.note || meta) && (
          <span className="mt-0.5 block text-[13px] leading-[18px] break-words whitespace-pre-line text-muted">
            {[entry.note, meta].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
      <span className="text-base font-semibold">{fmtDuration(work)}</span>
      {onEdit && <Icon size={16} strokeWidth={2.2} className="shrink-0 text-faint"><path d="M9 5l7 7-7 7" /></Icon>}
    </span>
  )
  const box = `block w-full rounded-[18px] px-4 py-3.5 text-left ${running ? 'border-[1.5px] border-green bg-white' : 'bg-card'}`
  return onEdit
    ? <button type="button" className={`${box} active:opacity-70`} onClick={() => onEdit(entry)}>{content}<span className="sr-only"> Bearbeiten</span></button>
    : <div className={box}>{content}</div>
}

/** Zwei große Summen nebeneinander. */
export function TotalsLine({ label, work, pause }: { label: string; work: number; pause: number }) {
  return (
    <dl className="grid grid-cols-2 gap-3">
      <div><dt className="text-[13px] text-muted">{label}</dt><dd className="text-[34px] leading-tight font-semibold tracking-[-0.03em] text-green">{fmtDuration(work)}</dd></div>
      <div><dt className="text-[13px] text-muted">Pausen</dt><dd className="text-[34px] leading-tight font-medium tracking-[-0.03em]">{fmtDuration(pause)}</dd></div>
    </dl>
  )
}
