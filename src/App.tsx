import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { getState, NoConnection, serverNow, supabase, type State } from './lib/api'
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

  const refresh = useCallback(async () => {
    try {
      setState(await getState()); setProblem(''); return true
    } catch (e) {
      setProblem(e instanceof NoConnection ? 'Keine Verbindung zum Server. Der Stand kann veraltet sein.' : messageOf(e)); return false
    }
  }, [])

  useEffect(() => {
    refresh()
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

  const owner = state?.role === 'owner'
  useEffect(() => { if (owner) syncPush().catch(() => {}) }, [owner])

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
  if (!state.role) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
        <AppMark size={56} />
        <p className="text-base leading-6">Dieses Konto hat keinen Zugriff. Bitte mit einem freigegebenen Konto anmelden.</p>
        <Button onClick={() => supabase.auth.signOut({ scope: 'local' })}>Abmelden</Button>
      </main>
    )
  }

  const edit = (entry: Entry) => setEditing({ entry, day: toLocal(entry.started_at).date })
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col pt-[env(safe-area-inset-top)]">
      {banner && (
        <p role="alert" className="flex items-center justify-center gap-2 bg-red px-5 py-3 text-center text-[15px] font-medium text-white">
          <Icon size={18} className="shrink-0"><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18" /></Icon>{banner}
        </p>
      )}
      <main className="flex flex-1 flex-col px-5 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
        {tab === 'today' && <Today state={state} stale={Boolean(problem)} setState={setState} refresh={refresh} onEdit={edit} />}
        {tab === 'history' && <History owner={owner} version={version} onEdit={edit} onAdd={(day) => setEditing({ entry: null, day })} />}
        {tab === 'export' && <Export />}
        {tab === 'profile' && <Profile state={state} refresh={refresh} />}
        {tab !== 'today' && <div className="h-6 shrink-0" />}
      </main>
      <nav aria-label="Bereiche" className="fixed inset-x-0 bottom-0 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-md">
          {TABS.map(([id, label, icon]) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined}
              onClick={() => { setTab(id); window.scrollTo(0, 0) }}
              className={`flex h-16 flex-1 flex-col items-center justify-center gap-[3px] text-xs ${tab === id ? 'font-semibold text-green' : 'font-medium text-muted'}`}>
              <span className={`flex h-8 w-14 items-center justify-center rounded-full ${tab === id ? 'bg-green-soft' : ''}`}>
                <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
              </span>
              {label}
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
