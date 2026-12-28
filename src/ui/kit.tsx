import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { serverNow } from '../lib/api'

const variants = {
  primary: 'bg-green text-white',
  outline: 'border-2 border-green bg-white text-green',
  danger: 'bg-red text-white',
  dangerText: 'text-red',
  plain: 'bg-card text-ink',
}

export function Button({ variant = 'primary', className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return (
    <button type="button" {...props}
      className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-[18px] px-4 text-[17px] font-semibold transition-[opacity,transform] duration-150 ease-out active:scale-[0.985] active:opacity-80 disabled:opacity-40 disabled:active:scale-100 ${variants[variant]} ${className}`} />
  )
}

export function Field({ label, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 block text-[13px] font-medium text-muted">{label}</span>
      <input {...props}
        className="block h-14 w-full min-w-0 appearance-none rounded-2xl border-[1.5px] border-line bg-card px-4 text-[17px] font-medium focus:border-green focus:bg-white focus:outline-none disabled:opacity-60" />
    </label>
  )
}

/** Nur der Schalter, ohne Beschriftung daneben. */
export function Toggle({ label, checked, onChange, disabled }:
  { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`flex h-8 w-13 shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 ease-out disabled:opacity-50 ${checked ? 'bg-green' : 'bg-[#a3ada7]'}`}>
      <span aria-hidden className={`size-[26px] rounded-full bg-white shadow-[0_1px_3px_rgb(16_26_20/0.25)] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${checked ? 'translate-x-5' : ''}`} />
    </button>
  )
}

/** Zeile mit Titel, Hinweis und Schalter. */
export function Switch({ label, hint, checked, onChange, disabled }:
  { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold">{label}</p>
        {hint && <p className="mt-0.5 text-[13px] leading-[18px] text-muted">{hint}</p>}
      </div>
      <Toggle label={label} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  )
}

export function Segments<T extends string>({ options, value, onChange, label }:
  { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-[14px] bg-[#f0f2f0] p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`min-h-11 flex-1 rounded-[11px] px-2 text-[15px] font-semibold ${value === id ? 'bg-white text-ink shadow-[0_1px_3px_rgb(16_26_20/0.12)]' : 'text-muted'}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) =>
  <section className={`rounded-[20px] p-4 ${/(^|\s)bg-/.test(className) ? '' : 'bg-card'} ${className}`}>{children}</section>

export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" className="flex items-start gap-1.5 text-sm leading-5 font-medium text-red-dark">
      <Icon size={16} className="mt-0.5 shrink-0 text-red"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.5" /></Icon>
      <span>{children}</span>
    </p>
  ) : null

/** Seitenkopf: große Überschrift, optional eine Zeile darunter. */
export const Title = ({ children, sub, aside }: { children: ReactNode; sub?: ReactNode; aside?: ReactNode }) => (
  <header className="flex items-center justify-between gap-4">
    <div>
      <h1 className="text-[30px] leading-9 font-bold tracking-[-0.02em]">{children}</h1>
      {sub && <p className="mt-0.5 text-[15px] text-muted">{sub}</p>}
    </div>
    {aside}
  </header>
)

export const Badge = ({ children }: { children: ReactNode }) =>
  <span className="inline-block rounded-md bg-line px-[7px] py-0.5 text-[11px] leading-4 font-semibold text-[#3f4943]">{children}</span>

export function Icon({ children, size = 22, className = '', strokeWidth = 2 }:
  { children: ReactNode; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" className={className}>{children}</svg>
  )
}

/** Grünes Quadrat mit Uhr, das Zeichen der App. */
export const AppMark = ({ size = 42 }: { size?: number }) => (
  <span aria-hidden className="flex shrink-0 items-center justify-center bg-green text-white" style={{ width: size, height: size, borderRadius: size * 0.31 }}>
    <Icon size={size * 0.53} strokeWidth={2.2}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Icon>
  </span>
)

/** Serverzeit, die im angegebenen Takt weiterläuft. */
export function useNow(everyMs: number) {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    setNow(serverNow())
    const id = setInterval(() => setNow(serverNow()), everyMs)
    return () => clearInterval(id)
  }, [everyMs])
  return now
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Etwas ist schiefgegangen.')
