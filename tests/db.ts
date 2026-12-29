// Echte Postgres-Datenbank im Prozess (PGlite) mit den echten Migrationen.
// Nur das, was Supabase mitbringt (Rollen, auth.users, auth.uid), wird nachgebildet.
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { readFileSync } from 'node:fs'

export const OWNER = '00000000-0000-0000-0000-000000000001'
export const VIEWER = '00000000-0000-0000-0000-000000000002'
export const STRANGER = '00000000-0000-0000-0000-000000000003'

const read = (name: string) =>
  readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8')

export async function createDb() {
  const db = new PGlite({ extensions: { btree_gist } })
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create schema auth; grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;`)
  await db.exec(read('20261228000001_schema.sql'))
  await db.exec(read('20261228000002_accounts.sql'))
  await db.exec(read('20261228000003_due_reminders.sql'))
  await db.exec(read('20261229000001_multi_user.sql'))
  await db.exec(`
    insert into auth.users values
      ('${OWNER}', 'owner@example.test', '{"name": "Testnutzerin"}'),
      ('${VIEWER}', 'viewer@example.test', '{"name": "Testleser"}'),
      ('${STRANGER}', 'fremd@example.test', null);`)
  return db
}

/** Führt SQL so aus, wie es die Supabase-Schnittstelle für ein angemeldetes Konto tut. */
export function as(db: PGlite, user: string | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [user ? JSON.stringify({ sub: user }) : ''])
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`)
    return (await tx.query<Record<string, any>>(sql, params)).rows
  })
}

/** Leert alle Bewegungsdaten; schneller als eine neue Datenbank pro Test. */
export const resetDb = (db: PGlite) =>
  db.exec(`
    truncate public.time_entries, public.breaks, public.entry_history, public.push_subscriptions, public.reminder_log, public.viewers;
    update public.profiles set day_off_date = null;
    insert into public.viewers (owner_id, email, viewer_id, accepted_at) values ('${OWNER}', 'viewer@example.test', '${VIEWER}', now());
    update public.reminders set enabled = false, weekdays = '{1,2,3,4,5}';`)
