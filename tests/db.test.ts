import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, createDb, resetDb, OWNER, STRANGER, VIEWER } from './db'

let db: PGlite
beforeAll(async () => { db = await createDb() })
beforeEach(() => resetDb(db))

const stamp = (a: string, u: string | null = OWNER) => as(db, u, `select public.stamp($1) s`, [a]).then((r) => r[0].s)
const save = (o: { id?: string; expected?: string; start: string; end: string | null; note?: string; breaks?: [string, string | null][] }, u = OWNER) =>
  as(db, u, `select public.save_entry($1,$2,$3,$4,$5,$6::jsonb) id`, [
    o.id ?? null, o.expected ?? null, o.start, o.end, o.note ?? '',
    JSON.stringify((o.breaks ?? []).map(([s, e]) => ({ started_at: s, ended_at: e }))),
  ]).then((r) => r[0].id as string)
const entries = (from = '2026-01-01', to = '2027-12-31') =>
  as(db, OWNER, `select public.get_entries($1,$2) e`, [from, to]).then((r) => r[0].e.entries)

describe('Stempeln', () => {
  it('durchläuft alle Zustände; Stopp beendet auch die Pause', async () => {
    let s = await stamp('start')
    expect(s.entries).toHaveLength(1)
    s = await stamp('break_start')
    expect(s.entries[0].breaks).toMatchObject([{ ended_at: null }])
    s = await stamp('break_end')
    expect(s.entries[0].breaks[0].ended_at).not.toBeNull()
    await stamp('break_start')
    s = await stamp('stop')
    expect(s.entries[0].ended_at).not.toBeNull()
    expect(s.entries[0].breaks.every((b: any) => b.ended_at)).toBe(true)
  })
  it('macht aus Doppeltipps keine doppelten Einträge', async () => {
    await Promise.all([stamp('start'), stamp('start')])
    expect(await entries()).toHaveLength(1)
    await Promise.all([stamp('break_start'), stamp('break_start')])
    expect((await entries())[0].breaks).toHaveLength(1)
    await Promise.all([stamp('stop'), stamp('stop')])
    expect(await entries()).toHaveLength(1)
  })
  it('erlaubt mehrere Einträge am Tag', async () => {
    await stamp('start'); await stamp('stop'); await stamp('start')
    expect(await entries()).toHaveLength(2)
  })
})

describe('Korrigieren', () => {
  const base = { start: '2026-05-04T06:00Z', end: '2026-05-04T14:00Z' }
  it('trägt nach, ändert, markiert und protokolliert', async () => {
    const id = await save({ ...base, breaks: [['2026-05-04T10:00Z', '2026-05-04T10:30Z']] })
    let [e] = await entries()
    expect(e).toMatchObject({ is_manual: true, is_edited: false })
    await save({ id, expected: e.updated_at, start: e.started_at, end: e.ended_at, note: 'nur Notiz', breaks: [[e.breaks[0].started_at, e.breaks[0].ended_at]] })
    ;[e] = await entries()
    expect(e).toMatchObject({ is_edited: false, note: 'nur Notiz' })
    await save({ id, expected: e.updated_at, ...base, end: '2026-05-04T15:00Z' })
    ;[e] = await entries()
    expect(e).toMatchObject({ is_edited: true, breaks: [] })
    const h = await as(db, OWNER, `select old_values from public.entry_history order by changed_at`)
    expect(h).toHaveLength(2)
    expect(h[1].old_values.breaks).toHaveLength(1)
  })
  it('lehnt ungültige Zeiten ab', async () => {
    await save(base)
    await expect(save({ start: base.end, end: base.start })).rejects.toThrow('nach dem Beginn')
    await expect(save({ start: '2026-05-04T13:59Z', end: '2026-05-04T16:00Z' })).rejects.toThrow('überschneidet')
    await expect(save({ start: '2026-05-05T06:00Z', end: null })).rejects.toThrow('Ende angeben')
    await expect(save({ start: '2099-05-05T06:00Z', end: '2099-05-05T07:00Z' })).rejects.toThrow('Zukunft')
    const day = { start: '2026-05-05T06:00Z', end: '2026-05-05T14:00Z' }
    await expect(save({ ...day, breaks: [['2026-05-05T05:00Z', '2026-05-05T07:00Z']] })).rejects.toThrow('innerhalb')
    await expect(save({ ...day, breaks: [['2026-05-05T13:00Z', '2026-05-05T14:01Z']] })).rejects.toThrow('innerhalb')
    await expect(save({ ...day, breaks: [['2026-05-05T09:00Z', '2026-05-05T08:00Z']] })).rejects.toThrow('nach ihrem Beginn')
    await expect(save({ ...day, breaks: [['2026-05-05T09:00Z', '2026-05-05T10:00Z'], ['2026-05-05T09:30Z', '2026-05-05T11:00Z']] })).rejects.toThrow('nicht überschneiden')
    expect(await entries()).toHaveLength(1)
  })
  it('erlaubt direkt anschließende Einträge und Pausen', async () => {
    await save({ ...base, end: '2026-05-04T14:00:40Z', breaks: [['2026-05-04T09:00Z', '2026-05-04T09:10:30Z'], ['2026-05-04T09:10Z', '2026-05-04T09:20Z']] })
    await save({ start: '2026-05-04T14:00Z', end: '2026-05-04T15:00Z' })
    expect(await entries()).toHaveLength(2)
  })
  it('überschreibt keine zwischenzeitliche Änderung', async () => {
    const id = await save(base)
    await expect(save({ id, expected: '2020-01-01T00:00Z', ...base })).rejects.toThrow('inzwischen geändert')
  })
  it('löscht und behält den alten Stand im Protokoll', async () => {
    const id = await save(base)
    await as(db, OWNER, `select public.delete_entry($1)`, [id])
    expect(await entries()).toHaveLength(0)
    expect(await as(db, OWNER, `select action from public.entry_history`)).toEqual([{ action: 'delete' }])
  })
  it('ordnet Einträge über Mitternacht dem Tag des Beginns zu', async () => {
    await save({ start: '2026-05-04T20:00Z', end: '2026-05-05T02:00Z' }) // 22:00 bis 04:00 in Berlin
    await save({ start: '2026-05-05T22:30Z', end: '2026-05-05T23:00Z' }) // 6. Mai, 00:30 in Berlin
    expect(await entries('2026-05-04', '2026-05-04')).toHaveLength(1)
    expect(await entries('2026-05-05', '2026-05-05')).toHaveLength(0)
    expect(await entries('2026-05-06', '2026-05-06')).toHaveLength(1)
  })
})

describe('Rechte', () => {
  const direct = [
    ...['profiles', 'time_entries', 'breaks', 'entry_history', 'reminders', 'push_subscriptions', 'reminder_log', 'viewers'].flatMap((t) => [
      `insert into public.${t} default values`, `delete from public.${t}`,
    ]),
    `update public.time_entries set note = 'x'`,
    `update public.profiles set name = 'x'`,
    `select * from public.push_subscriptions`,
    `select * from public.viewers`,
    `select public.claim_due_reminders()`,
  ]
  it.each(direct)('kein Konto darf an den Funktionen vorbei: %s', async (sql) => {
    await expect(as(db, OWNER, sql)).rejects.toThrow('permission denied')
    await expect(as(db, VIEWER, sql)).rejects.toThrow('permission denied')
  })
  it('jeder schreibt nur in sein eigenes Konto', async () => {
    await stamp('start', VIEWER)
    expect(await entries()).toHaveLength(0)
    const [r] = await as(db, VIEWER, `select public.get_state() s`)
    expect(r.s).toMatchObject({ own: true, user_id: VIEWER, name: 'Testleser' })
    expect(r.s.entries).toHaveLength(1)
    const id = await save({ start: '2026-05-04T06:00Z', end: '2026-05-04T07:00Z' })
    await as(db, VIEWER, `select public.delete_entry($1)`, [id])
    expect(await entries()).toHaveLength(1)
    const [e] = await entries()
    await expect(save({ id, expected: e.updated_at, start: e.started_at, end: e.ended_at, note: 'fremd' }, VIEWER)).rejects.toThrow('existiert nicht')
  })
  it('Mitlesende sehen Zeiten, aber weder Verlauf noch Erinnerungen', async () => {
    await stamp('start')
    const id = await save({ start: '2026-05-04T06:00Z', end: '2026-05-04T07:00Z' })
    await as(db, OWNER, `select public.delete_entry($1)`, [id])
    const [r] = await as(db, VIEWER, `select public.get_state($1) s, public.get_entries('2026-01-01','2027-12-31',$1) e, public.get_reminders() r`, [OWNER])
    expect(r.s).toMatchObject({ own: false, user_id: OWNER, name: 'Testnutzerin' })
    expect(r.s.entries).toHaveLength(1)
    expect(r.e.entries).toHaveLength(1)
    expect(await as(db, VIEWER, `select * from public.entry_history`)).toEqual([])
    expect(await as(db, OWNER, `select * from public.entry_history`)).toHaveLength(1)
    expect(await as(db, VIEWER, `select * from public.reminders where user_id = $1`, [OWNER])).toEqual([])
    const [me] = await as(db, VIEWER, `select public.get_state() s`)
    expect(me.s.accounts).toEqual([{ id: OWNER, name: 'Testnutzerin' }])
  })
  it('anonyme und fremde Konten sehen nichts', async () => {
    await stamp('start')
    await expect(as(db, null, `select public.get_state()`)).rejects.toThrow('permission denied')
    await expect(as(db, null, `select * from public.time_entries`)).rejects.toThrow('permission denied')
    expect(await as(db, STRANGER, `select * from public.time_entries`)).toEqual([])
    expect(await as(db, STRANGER, `select * from public.profiles where id = $1`, [OWNER])).toEqual([])
    await expect(as(db, STRANGER, `select public.get_state($1)`, [OWNER])).rejects.toThrow('Keine Berechtigung')
    await expect(as(db, STRANGER, `select public.get_entries('2026-01-01','2027-12-31',$1)`, [OWNER])).rejects.toThrow('Keine Berechtigung')
  })
})

describe('Einladungen', () => {
  const sharing = (u: string) => as(db, u, `select public.get_sharing() s`).then((r) => r[0].s)
  const canRead = (u: string) => as(db, u, `select public.get_state($1)`, [OWNER]).then(() => true, () => false)
  it('wirkt erst nach dem Annehmen und endet mit dem Entfernen', async () => {
    await as(db, OWNER, `select public.invite_viewer(' Fremd@Example.test ')`)
    expect(await canRead(STRANGER)).toBe(false)
    expect((await sharing(STRANGER)).invitations).toEqual([{ owner_id: OWNER, name: 'Testnutzerin' }])
    expect((await sharing(OWNER)).viewers).toContainEqual({ email: 'fremd@example.test', name: null, accepted: false })
    await as(db, STRANGER, `select public.accept_invitation($1)`, [OWNER])
    expect(await canRead(STRANGER)).toBe(true)
    expect((await sharing(STRANGER)).watching).toEqual([{ owner_id: OWNER, name: 'Testnutzerin' }])
    await as(db, OWNER, `select public.remove_viewer('fremd@example.test')`)
    expect(await canRead(STRANGER)).toBe(false)
  })
  it('lässt sich ablehnen und verlassen', async () => {
    await as(db, OWNER, `select public.invite_viewer('fremd@example.test')`)
    await as(db, STRANGER, `select public.leave_owner($1)`, [OWNER])
    expect((await sharing(OWNER)).viewers.map((v: any) => v.email)).toEqual(['viewer@example.test'])
    await as(db, VIEWER, `select public.leave_owner($1)`, [OWNER])
    expect(await canRead(VIEWER)).toBe(false)
  })
  it('nur die eingeladene Adresse kann annehmen', async () => {
    await as(db, OWNER, `select public.invite_viewer('jemand@example.test')`)
    await expect(as(db, STRANGER, `select public.accept_invitation($1)`, [OWNER])).rejects.toThrow('gibt es nicht')
    expect(await canRead(STRANGER)).toBe(false)
  })
  it('prüft die Adresse', async () => {
    await expect(as(db, OWNER, `select public.invite_viewer('kein-at')`)).rejects.toThrow('gültige')
    await expect(as(db, OWNER, `select public.invite_viewer('owner@example.test')`)).rejects.toThrow('eigene Adresse')
  })
})

describe('Konten', () => {
  it('jedes neue Konto bekommt Profil und Erinnerungen', async () => {
    const id = '00000000-0000-0000-0000-000000000010'
    await db.query(`insert into auth.users values ($1, 'neu@example.test', '{"name": " Neue Person "}')`, [id])
    const [r] = await as(db, id, `select public.get_state() s, public.get_reminders() r`)
    expect(r.s).toMatchObject({ own: true, name: 'Neue Person', entries: [], accounts: [], invitations: 0 })
    expect(r.r).toHaveLength(4)
    await as(db, id, `select public.set_name('Anders')`)
    expect((await as(db, id, `select public.get_state() s`))[0].s.name).toBe('Anders')
    await db.query(`delete from auth.users where id = $1`, [id])
  })
})

describe('Erinnerungen', () => {
  const due = (now: string) =>
    db.query<any>(`select type from public.claim_due_reminders($1)`, [now]).then((r) => r.rows.map((x) => x.type))
  const enable = (type: string, value: string) =>
    db.exec(`update public.reminders set enabled = true, ${value} where type = '${type}'`)
  const entry = (start: string, end: string | null = null) =>
    db.query<any>(`insert into public.time_entries (user_id, started_at, ended_at) values ($1,$2,$3) returning id`, [OWNER, start, end]).then((r) => r.rows[0].id)
  beforeEach(() => as(db, OWNER, `select public.save_push_subscription('https://push.example.test/1','a','b')`))

  // Montag, 4. Mai 2026; Berlin = UTC+2
  it('Beginn vergessen: zur Uhrzeit, einmal, nur ohne Eintrag', async () => {
    await enable('begin_missing', `"time" = '08:30'`)
    expect(await due('2026-05-04T06:29:59Z')).toEqual([])
    expect(await due('2026-05-04T06:30Z')).toEqual(['begin_missing'])
    expect(await due('2026-05-04T06:31Z')).toEqual([])
    expect(await due('2026-05-05T06:45Z')).toEqual([]) // Fenster vorbei
    expect(await due('2026-05-09T06:30Z')).toEqual([]) // Samstag
    await entry('2026-05-06T06:00Z', '2026-05-06T06:10Z')
    expect(await due('2026-05-06T06:30Z')).toEqual([])
  })
  it('rechnet die Uhrzeit im Winter mit Winterzeit', async () => {
    await enable('begin_missing', `"time" = '08:30'`)
    expect(await due('2026-12-07T06:30Z')).toEqual([])
    expect(await due('2026-12-07T07:30Z')).toEqual(['begin_missing'])
  })
  it('Pause fällig: zählt ab der letzten Pause', async () => {
    await enable('break_due', 'duration_minutes = 60')
    const id = await entry('2026-05-04T06:00Z')
    expect(await due('2026-05-04T06:59Z')).toEqual([])
    expect(await due('2026-05-04T07:00Z')).toEqual(['break_due'])
    expect(await due('2026-05-04T07:01Z')).toEqual([])
    await db.query(`insert into public.breaks (entry_id, started_at) values ($1,'2026-05-04T07:10Z')`, [id])
    expect(await due('2026-05-04T08:30Z')).toEqual([])
    await db.exec(`update public.breaks set ended_at = '2026-05-04T08:30Z'`)
    expect(await due('2026-05-04T09:29Z')).toEqual([])
    expect(await due('2026-05-04T09:30Z')).toEqual(['break_due'])
  })
  it('Pause läuft noch: einmal pro Pause', async () => {
    await enable('break_running', 'duration_minutes = 45')
    const id = await entry('2026-05-04T06:00Z')
    await db.query(`insert into public.breaks (entry_id, started_at) values ($1,'2026-05-04T10:00Z')`, [id])
    expect(await due('2026-05-04T10:44Z')).toEqual([])
    expect(await due('2026-05-04T10:45Z')).toEqual(['break_running'])
    expect(await due('2026-05-04T10:46Z')).toEqual([])
  })
  it('Stopp vergessen: nur wenn ein Eintrag läuft', async () => {
    await enable('stop_missing', `"time" = '19:00'`)
    expect(await due('2026-05-04T17:00Z')).toEqual([])
    await entry('2026-05-04T06:00Z')
    expect(await due('2026-05-04T17:01Z')).toEqual(['stop_missing'])
    expect(await due('2026-05-04T17:02Z')).toEqual([])
  })
  it('„Heute frei“ unterdrückt alles an diesem Tag', async () => {
    await enable('begin_missing', `"time" = '08:30'`)
    await db.exec(`update public.profiles set day_off_date = '2026-05-04' where id = '${OWNER}'`)
    expect(await due('2026-05-04T06:30Z')).toEqual([])
    expect(await due('2026-05-05T06:30Z')).toEqual(['begin_missing'])
  })
  it('ohne Gerät wird nichts als gesendet verbucht', async () => {
    await enable('begin_missing', `"time" = '08:30'`)
    await db.exec(`delete from public.push_subscriptions`)
    expect(await due('2026-05-04T06:30Z')).toEqual([])
    expect((await db.query(`select * from public.reminder_log`)).rows).toEqual([])
  })
})
