import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './lib/api'
import { getState, NoConnection, serverNow, type Account, type State } from './lib/api'
import { syncPush } from './lib/push'
import { toLocal, type Entry } from './lib/time'
import { Export } from './screens/Export'
import { History } from './screens/History'
import { Login } from './screens/Login'
import { Profile } from './screens/Profile'
import { Today } from './screens/Today'
import { Editor } from './ui/Editor'
import { AppMark, Button, Icon, messageOf } from './ui/kit'

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return null
  return session ? <Main key={session.user.id} /> : <Login />
}

type Tab = 'today' | 'history' | 'export' | 'profile'
const TABS: [Tab, string, ReactNode][] = [
  ['today', 'Heute', <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>],
  ['history', 'Verlauf', <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>],
  ['export', 'Export', <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />],
  ['profile', 'Profil', <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>],
]

function Main() {
  const [tab, setTab] = useState<Tab>('today')
  const [state, setState] = useState<State | null>(null)
  const [problem, setProblem] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [version, setVersion] = useState(0)
  const [editing, setEditing] = useState<{ entry: Entry | null; day: string } | null>(null)
  // Wessen Zeiten gezeigt werden: null sind die eigenen.
  const [viewing, setViewing] = useState<string | null>(null)
  const viewingRef = useRef(viewing)
  viewingRef.current = viewing

  const refresh = useCallback(async () => {
    const user = viewingRef.current
    try {
      const next = await getState(user)
      if (viewingRef.current === user) setState(next)
      setProblem(''); return true
    } catch (e) {
      // Die Freigabe wurde entzogen: zurück zu den eigenen Zeiten.
      if (user && !(e instanceof NoConnection)) { setViewing(null); return false }
      setProblem(e instanceof NoConnection ? 'Keine Verbindung zum Server. Der Stand kann veraltet sein.' : messageOf(e)); return false
    }
  }, [])
  useEffect(() => { refresh() }, [viewing, refresh])

  useEffect(() => {
    // Stempeln auf einem anderen Gerät soll hier auch ankommen.
    const check = () => { setOnline(navigator.onLine); if (navigator.onLine && document.visibilityState === 'visible') refresh() }
    const id = setInterval(check, 60_000)
    const onMessage = (e: MessageEvent) => { if (e.data === 'open-today') { setTab('today'); refresh() } }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [refresh])

  useEffect(() => { syncPush().catch(() => {}) }, [])

  const banner = !online ? 'Kein Netz. Stempeln ist gerade nicht möglich.' : problem
  if (!state) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
        <AppMark size={56} />
        {banner
          ? <><p role="alert" className="text-base leading-6">{banner}</p><Button onClick={refresh}>Erneut versuchen</Button></>
          : <p role="status" className="text-muted">Lädt …</p>}
      </main>
    )
  }
  // Ein Wechsel ist angestoßen, der neue Stand aber noch nicht da.
  const switching = (state.own ? null : state.user_id) !== viewing
  const owner = state.own && !switching
  const person = owner ? undefined : state.name
  const showProfile = tab === 'profile'
  const edit = (entry: Entry) => setEditing({ entry, day: toLocal(entry.started_at).date })
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col pt-[env(safe-area-inset-top)]">
      {banner && (
        <p role="alert" className="flex items-center justify-center gap-2 bg-red px-5 py-3 text-center text-[15px] font-medium text-white">
          <Icon size={18} className="shrink-0"><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18" /></Icon>{banner}
        </p>
      )}
      <main className="flex flex-1 flex-col px-5 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
        {!showProfile && state.accounts.length > 0 && (
          <AccountBar accounts={state.accounts} value={viewing} onChange={(v) => { setViewing(v); window.scrollTo(0, 0) }} />
        )}
        {!showProfile && state.invitations > 0 && (
          <button type="button" onClick={() => { setViewing(null); setTab('profile') }}
            className="mb-5 flex w-full items-center gap-3 rounded-[18px] bg-green-soft px-4 py-3.5 text-left text-[15px] font-medium text-green-dark">
            <Icon size={20} className="shrink-0"><path d="M4 6h16v12H4zM4 7l8 6 8-6" /></Icon>
            <span className="flex-1">{state.invitations === 1 ? 'Du hast eine Einladung zum Mitlesen.' : `Du hast ${state.invitations} Einladungen zum Mitlesen.`}</span>
            <span className="font-semibold">Ansehen</span>
          </button>
        )}
        {switching && !showProfile
          ? <p role="status" className="py-10 text-center text-muted">Lädt …</p>
          : <>
            {tab === 'today' && <Today state={state} stale={Boolean(problem)} setState={setState} refresh={refresh} onEdit={edit} />}
            {tab === 'history' && <History key={viewing ?? 'me'} owner={owner} user={viewing} person={person} version={version} onEdit={edit} onAdd={(day) => setEditing({ entry: null, day })} />}
            {tab === 'export' && <Export user={viewing} person={person} />}
          </>}
        {showProfile && (state.own ? <Profile state={state} refresh={refresh} /> : <p role="status" className="py-10 text-center text-muted">Lädt …</p>)}
        {tab !== 'today' && <div className="h-6 shrink-0" />}
      </main>
      <nav aria-label="Bereiche" className="fixed inset-x-0 bottom-0 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-md">
          {TABS.map(([id, label, icon]) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined}
              onClick={() => { if (id === 'profile') setViewing(null); setTab(id); window.scrollTo(0, 0) }}
              className={`flex h-16 flex-1 flex-col items-center justify-center gap-[3px] text-xs ${tab === id ? 'font-semibold text-green' : 'font-medium text-muted'}`}>
              <span className={`flex h-8 w-14 items-center justify-center rounded-full ${tab === id ? 'bg-green-soft' : ''}`}>
                <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
              </span>
              <span className="relative">{label}{id === 'profile' && state.invitations > 0 && <span aria-label="neue Einladung" className="absolute -top-0.5 -right-2.5 size-2 rounded-full bg-red" />}</span>
            </button>
          ))}
        </div>
      </nav>
      {editing && (
        <Editor entry={editing.entry} day={editing.day || toLocal(serverNow()).date} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setVersion((v) => v + 1); refresh() }} />
      )}
    </div>
  )
}

/** Umschalten zwischen den eigenen Zeiten und denen, bei denen man mitliest. */
function AccountBar({ accounts, value, onChange }: { accounts: Account[]; value: string | null; onChange: (v: string | null) => void }) {
  const options: [string | null, string][] = [[null, 'Meine Zeiten'], ...accounts.map((a): [string, string] => [a.id, a.name])]
  return (
    <div role="group" aria-label="Wessen Zeiten" className="-mx-5 mb-5 flex gap-2 overflow-x-auto px-5 pb-1">
      {options.map(([id, name]) => (
        <button key={id ?? 'me'} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`min-h-10 shrink-0 rounded-full px-4 text-[15px] font-semibold ${value === id ? 'bg-ink text-white' : 'bg-card text-muted ring-1 ring-line ring-inset'}`}>
          {name}
        </button>
      ))}
    </div>
  )
}
