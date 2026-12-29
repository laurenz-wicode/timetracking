// Lokales Backend zum Ausprobieren ohne Supabase: echte Migrationen in PGlite,
// dazu gerade genug von der Supabase-Schnittstelle (Login und rpc) für die App.
// Start: npm run dev:local — Anmeldung mit den Testkonten, jedes Passwort außer "falsch".
// Registrieren legt ein Konto an, das sofort als bestätigt gilt.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { as, createDb, resetDb } from '../tests/db'

const db = await createDb()
await resetDb(db) // Testnutzerin teilt mit dem Testleser
const userId = async (email: string) =>
  (await db.query<{ id: string }>(`select id from auth.users where lower(email) = lower($1)`, [email])).rows[0]?.id
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

createServer(async (req, res) => {
  const send = (status: number, body?: unknown) => {
    res.writeHead(status, {
      'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*, authorization', 'Access-Control-Allow-Methods': '*',
    })
    res.end(body === undefined ? undefined : JSON.stringify(body))
  }
  if (req.method === 'OPTIONS') return send(204)
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  const path = new URL(req.url!, 'http://x').pathname

  if (path === '/auth/v1/signup') {
    if (await userId(body.email)) return send(200, { id: randomUUID(), email: body.email, identities: [] })
    const id = randomUUID()
    await db.query(`insert into auth.users values ($1, lower($2), $3)`, [id, body.email, JSON.stringify(body.data ?? {})])
    return send(200, { id, email: body.email, aud: 'authenticated', identities: [{ id }], app_metadata: {}, user_metadata: body.data ?? {} })
  }
  if (path === '/auth/v1/token') {
    const id = await userId(body.email)
    if (!id || body.password === 'falsch') return send(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'x' })
    const exp = Math.floor(Date.now() / 1000) + 86_400
    return send(200, {
      access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp })}.x`, refresh_token: 'x', token_type: 'bearer',
      expires_in: 86_400, expires_at: exp, user: { id, email: body.email, aud: 'authenticated', app_metadata: {}, user_metadata: {} },
    })
  }
  if (path.startsWith('/auth/v1/')) return send(204)
  if (path === '/functions/v1/push') return send(200, { sent: 0, failed: 0 })

  const fn = path.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1]
  if (!fn) return send(404, { code: '404', message: 'unbekannt' })
  let user: string | null = null
  try { user = JSON.parse(Buffer.from(req.headers.authorization!.split('.')[1], 'base64url').toString()).sub } catch { /* anonym */ }
  const keys = Object.keys(body)
  const values = keys.map((k) => (k === 'p_breaks' ? JSON.stringify(body[k]) : body[k]))
  try {
    const rows = await as(db, user, `select to_jsonb(public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})) r`, values)
    send(200, rows[0].r)
  } catch (e) {
    const { code, message } = e as { code?: string; message: string }
    send(400, { code: code ?? 'XX000', message })
  }
}).listen(54329, '127.0.0.1', () => console.log('Lokales Backend: http://127.0.0.1:54329'))
