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
      className={`min-h-14 w-full rounded-2xl px-4 text-[17px] font-semibold transition-opacity active:opacity-70 disabled:opacity-40 ${variants[variant]} ${className}`} />
  )
}

export function Field({ label, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1 block text-sm text-muted">{label}</span>
      <input {...props} className="block h-14 w-full min-w-0 appearance-none rounded-xl border border-line bg-white px-3 text-[17px]" />
    </label>
  )
}

export function Switch({ label, checked, onChange, disabled }:
  { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center justify-between gap-4 text-left text-[17px] font-medium">
      <span>{label}</span>
      <span className="flex shrink-0 items-center gap-2 text-sm font-normal text-muted">
        {checked ? 'An' : 'Aus'}
        <span aria-hidden className={`flex h-8 w-13 items-center rounded-full p-1 transition-colors ${checked ? 'bg-green' : 'bg-[#8b948d]'} ${disabled ? 'opacity-50' : ''}`}>
          <span className={`size-6 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
        </span>
      </span>
    </button>
  )
}

export function Segments<T extends string>({ options, value, onChange, label }:
  { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-2xl bg-card p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`min-h-12 flex-1 rounded-xl px-2 text-[15px] font-semibold ${value === id ? 'bg-green text-white' : 'text-muted'}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) =>
  <section className={`rounded-2xl bg-card p-4 ${className}`}>{children}</section>

export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? <p role="alert" className="font-medium text-red">{children}</p> : null

export const Title = ({ children }: { children: ReactNode }) => <h1 className="text-2xl font-bold">{children}</h1>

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
