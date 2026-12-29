import { createClient } from '@supabase/supabase-js'
import type { Break, Entry } from './time'

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)

export type Account = { id: string; name: string }
/** Stand eines Kontos: das eigene (own) oder eines, bei dem man mitliest. */
export type State = {
  now: string; me: string; user_id: string; own: boolean; name: string; day_off: boolean
  accounts: Account[]; invitations: number; entries: Entry[]
}
export type Sharing = {
  viewers: { email: string; name: string | null; accepted: boolean }[]
  invitations: { owner_id: string; name: string }[]
  watching: { owner_id: string; name: string }[]
}
export type StampAction = 'start' | 'break_start' | 'break_end' | 'stop'
export type ReminderType = 'begin_missing' | 'break_due' | 'break_running' | 'stop_missing'
export type Reminder = {
  type: ReminderType; enabled: boolean; weekdays: number[]; time: string | null; duration_minutes: number | null
}

/** Der Server hat nicht geantwortet; ob die Aktion ankam, ist offen. */
export class NoConnection extends Error {
  constructor() { super('Keine Verbindung zum Server.') }
}

// Uhr des Servers, damit eine falsch gestellte Handy-Uhr nichts verfälscht.
let offset = 0
export const serverNow = () => Date.now() + offset

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args).abortSignal(AbortSignal.timeout(10_000))
  if (error) {
    // Fehler ohne Code kommen nicht von der Datenbank, sondern vom Netz.
    if (!error.code || error.code === '20') throw new NoConnection()
    throw new Error(error.message)
  }
  if (data && typeof data === 'object' && 'now' in data) offset = Date.parse(data.now as string) - Date.now()
  return data as T
}

export const getState = (user: string | null = null) => rpc<State>('get_state', { p_user: user })
export const stamp = (action: StampAction) => rpc<State>('stamp', { p_action: action })
export const getEntries = (from: string, to: string, user: string | null = null) =>
  rpc<{ entries: Entry[] }>('get_entries', { p_from: from, p_to: to, p_user: user }).then((r) => r.entries)
export const saveEntry = (
  original: Entry | null, v: { started_at: string; ended_at: string | null; note: string; breaks: Break[] },
) => rpc<string>('save_entry', {
  p_id: original?.id ?? null, p_expected: original?.updated_at ?? null,
  p_started_at: v.started_at, p_ended_at: v.ended_at, p_note: v.note, p_breaks: v.breaks,
})
export const deleteEntry = (id: string) => rpc<void>('delete_entry', { p_id: id })
export const setDayOff = (on: boolean) => rpc<void>('set_day_off', { p_on: on })
export const getReminders = () => rpc<Reminder[]>('get_reminders')
export const saveReminder = (r: Reminder) => rpc<void>('save_reminder', {
  p_type: r.type, p_enabled: r.enabled, p_weekdays: r.weekdays, p_time: r.time, p_duration: r.duration_minutes,
})
export const savePushSubscription = (endpoint: string, p256dh: string, auth: string) =>
  rpc<void>('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth })
export const deletePushSubscription = (endpoint: string) => rpc<void>('delete_push_subscription', { p_endpoint: endpoint })

export const setName = (name: string) => rpc<void>('set_name', { p_name: name })
export const getSharing = () => rpc<Sharing>('get_sharing')
export const inviteViewer = (email: string) => rpc<void>('invite_viewer', { p_email: email })
export const removeViewer = (email: string) => rpc<void>('remove_viewer', { p_email: email })
export const acceptInvitation = (owner: string) => rpc<void>('accept_invitation', { p_owner: owner })
export const leaveOwner = (owner: string) => rpc<void>('leave_owner', { p_owner: owner })

export async function sendTestPush(): Promise<{ sent: number; failed: number }> {
  const { data, error } = await supabase.functions.invoke('push', { body: { action: 'test' } })
  if (error) throw new Error('Die Testnachricht konnte nicht gesendet werden.')
  return data
}
