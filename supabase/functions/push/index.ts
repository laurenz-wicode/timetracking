// Sendet Web-Push-Nachrichten.
// - Cron (jede Minute): Header x-cron-secret, sendet fällige Erinnerungen.
// - App: angemeldete Nutzerin mit { action: 'test' }, sendet eine Testnachricht.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const env = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Umgebungsvariable ${name} fehlt`)
  return value
}

const TEXTS: Record<string, { title: string; body: string }> = {
  begin_missing: { title: 'Schon angefangen?', body: 'Heute ist noch kein Beginn gestempelt.' },
  break_due: { title: 'Zeit für eine Pause', body: 'Du arbeitest schon länger ohne Pause.' },
  break_running: { title: 'Pause läuft noch', body: 'Bist du schon wieder am Arbeiten?' },
  stop_missing: { title: 'Schon Feierabend?', body: 'Es läuft noch ein Eintrag.' },
  test: { title: 'Testnachricht', body: 'Push funktioniert auf diesem Gerät.' },
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

    /** Sendet an alle Geräte und räumt abgemeldete Geräte auf. */
    const send = async (userId: string, type: string) => {
      const { data: devices, error } = await db.from('push_subscriptions').select('id, endpoint, keys').eq('user_id', userId)
      if (error) throw error
      const results = await Promise.all(devices.map(async (d) => {
        try {
          const r = webpush.generateRequestDetails({ endpoint: d.endpoint, keys: d.keys }, JSON.stringify({ ...TEXTS[type], tag: type }), {
            TTL: 3600,
            urgency: 'high',
            vapidDetails: { subject: env('VAPID_SUBJECT'), publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY') },
          })
          const res = await fetch(r.endpoint, { method: r.method, headers: r.headers, body: r.body, signal: AbortSignal.timeout(10_000) })
          if (res.status === 404 || res.status === 410) await db.from('push_subscriptions').delete().eq('id', d.id)
          if (!res.ok) console.error('Push abgelehnt', type, res.status, await res.text())
          return res.ok
        } catch (e) {
          console.error('Push fehlgeschlagen', type, e)
          return false
        }
      }))
      const sent = results.filter(Boolean).length
      return { sent, failed: results.length - sent }
    }

    const secret = req.headers.get('x-cron-secret')
    if (secret) {
      const { data: ok, error: secretError } = await db.rpc('check_cron_secret', { p_secret: secret })
      if (secretError) throw secretError
      if (!ok) return json(401, { error: 'Nicht erlaubt' })
      const { data: due, error } = await db.rpc('claim_due_reminders')
      if (error) throw error
      let sent = 0
      for (const r of due) {
        const result = await send(r.user_id, r.type)
        sent += result.sent
        // Kam sie auf keinem Gerät an, darf der nächste Lauf es noch einmal versuchen.
        if (!result.sent) {
          await db.from('reminder_log').delete().eq('reminder_id', r.reminder_id).eq('occasion_key', r.occasion_key)
        }
      }
      return json(200, { due: due.length, sent })
    }

    const token = req.headers.get('Authorization')?.replace('Bearer ', '')
    const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } }
    if (!user) return json(401, { error: 'Nicht angemeldet' })
    const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle()
    if (profile?.role !== 'owner') return json(403, { error: 'Nur die Nutzerin darf Testnachrichten senden' })
    return json(200, await send(user.id, 'test'))
  } catch (e) {
    console.error(e)
    return json(500, { error: 'Interner Fehler' })
  }
})
