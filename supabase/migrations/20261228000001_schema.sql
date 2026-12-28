-- Zeiterfassung: Tabellen, Leserechte und Datenbankfunktionen.
-- Grundsatz: Clients dürfen Tabellen nur lesen. Jede Änderung läuft über
-- Funktionen, die zuerst prüfen, ob der Aufrufer die Rolle "owner" hat.
-- Prüfungen und Summen rechnen auf volle Minuten, also genau mit dem, was angezeigt wird.

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
create schema if not exists private;

create type public.user_role as enum ('owner', 'viewer');
create type public.reminder_type as enum ('begin_missing', 'break_due', 'break_running', 'stop_missing');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  role public.user_role not null unique, -- genau eine Nutzerin, genau ein Mitleser
  day_off_date date
);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  started_at timestamptz not null,
  ended_at timestamptz,
  note text not null default '' check (char_length(note) <= 2000),
  is_edited boolean not null default false,
  is_manual boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint entry_end_after_start check (
    date_trunc('minute', ended_at at time zone 'UTC') >= date_trunc('minute', started_at at time zone 'UTC')
  ),
  constraint entries_no_overlap exclude using gist (
    user_id extensions.gist_uuid_ops with =,
    tsrange(date_trunc('minute', started_at at time zone 'UTC'), date_trunc('minute', ended_at at time zone 'UTC')) with &&
  )
);
create unique index one_running_entry on public.time_entries (user_id) where ended_at is null;
create index time_entries_started on public.time_entries (started_at);

create table public.breaks (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.time_entries (id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  constraint break_end_after_start check (
    date_trunc('minute', ended_at at time zone 'UTC') >= date_trunc('minute', started_at at time zone 'UTC')
  ),
  constraint breaks_no_overlap exclude using gist (
    entry_id extensions.gist_uuid_ops with =,
    tsrange(date_trunc('minute', started_at at time zone 'UTC'), date_trunc('minute', ended_at at time zone 'UTC')) with &&
  )
);
create unique index one_running_break on public.breaks (entry_id) where ended_at is null;
create index breaks_entry on public.breaks (entry_id);

-- Kein Fremdschlüssel: das Protokoll überlebt das Löschen eines Eintrags.
create table public.entry_history (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  changed_at timestamptz not null default now(),
  action text not null check (action in ('update', 'delete')),
  old_values jsonb not null
);
create index entry_history_entry on public.entry_history (entry_id);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type public.reminder_type not null,
  enabled boolean not null default false,
  weekdays int[] not null default '{1,2,3,4,5}' check (weekdays <@ array[1,2,3,4,5,6,7]),
  "time" time,
  duration_minutes int check (duration_minutes between 1 and 1440),
  unique (user_id, type),
  check (case when type in ('begin_missing', 'stop_missing') then "time" is not null else duration_minutes is not null end)
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  keys jsonb not null
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

create table public.reminder_log (
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  occasion_key text not null,
  sent_at timestamptz not null default now(),
  primary key (reminder_id, occasion_key)
);

-- Rollenprüfung ---------------------------------------------------------------

create function private.my_role() returns public.user_role
language sql stable security definer set search_path = ''
as $$ select role from public.profiles where id = (select auth.uid()) $$;

create function private.berlin_today() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Europe/Berlin')::date $$;

-- Prüft die Rolle und sperrt das Profil, damit parallele Aufrufe (Doppeltipp,
-- zwei Geräte) nacheinander laufen.
create function private.lock_owner() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from public.profiles
   where id = (select auth.uid()) and role = 'owner' for update;
  if v_id is null then
    raise exception 'Nur die Nutzerin darf Zeiten ändern.' using errcode = '42501';
  end if;
  return v_id;
end $$;

create function private.minute(t timestamptz) returns timestamptz
language sql immutable set search_path = ''
as $$ select date_trunc('minute', t at time zone 'UTC') at time zone 'UTC' $$;

-- Row Level Security: nur Lesen, nur für die zwei Rollen ------------------------

alter table public.profiles enable row level security;
alter table public.time_entries enable row level security;
alter table public.breaks enable row level security;
alter table public.entry_history enable row level security;
alter table public.reminders enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_log enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.time_entries, public.breaks, public.entry_history, public.reminders to authenticated;
grant all on all tables in schema public to service_role;

create policy read_profiles on public.profiles for select to authenticated using ((select private.my_role()) is not null);
create policy read_entries on public.time_entries for select to authenticated using ((select private.my_role()) is not null);
create policy read_breaks on public.breaks for select to authenticated using ((select private.my_role()) is not null);
create policy read_history on public.entry_history for select to authenticated using ((select private.my_role()) is not null);
create policy read_reminders on public.reminders for select to authenticated using ((select private.my_role()) is not null);
-- push_subscriptions und reminder_log: keine Policy, also für Clients unsichtbar.

-- Lesen -----------------------------------------------------------------------

create function private.entry_json(e public.time_entries) returns jsonb
language sql stable set search_path = ''
as $$
  select to_jsonb(e) - 'user_id' || jsonb_build_object('breaks', coalesce((
    select jsonb_agg(jsonb_build_object('started_at', b.started_at, 'ended_at', b.ended_at) order by b.started_at, b.ended_at)
      from public.breaks b where b.entry_id = e.id), '[]'::jsonb))
$$;

create function public.get_entries(p_from date, p_to date) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('now', clock_timestamp(), 'entries', coalesce(
    jsonb_agg(private.entry_json(e) order by e.started_at), '[]'::jsonb))
    from public.time_entries e
   where e.started_at >= (p_from::timestamp at time zone 'Europe/Berlin')
     and e.started_at < ((p_to + 1)::timestamp at time zone 'Europe/Berlin')
$$;

-- Einträge von heute und ein eventuell noch laufender von gestern.
create function public.get_state() returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'now', clock_timestamp(),
    'role', (select private.my_role()),
    'name', (select name from public.profiles where id = (select auth.uid())),
    'day_off', coalesce((select day_off_date = private.berlin_today() from public.profiles where role = 'owner'), false),
    'entries', coalesce((
      select jsonb_agg(private.entry_json(e) order by e.started_at) from public.time_entries e
       where e.ended_at is null
          or e.started_at >= (private.berlin_today()::timestamp at time zone 'Europe/Berlin')), '[]'::jsonb))
$$;

create function public.get_reminders() returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', type, 'enabled', enabled, 'weekdays', weekdays,
    'time', to_char("time", 'HH24:MI'), 'duration_minutes', duration_minutes) order by type), '[]'::jsonb)
    from public.reminders
$$;

-- Stempeln: jede Aktion nennt ihr Ziel und ist beim zweiten Aufruf wirkungslos ----

create function public.stamp(p_action text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.lock_owner();
  v_now timestamptz := clock_timestamp();
  v_entry uuid;
begin
  select id into v_entry from public.time_entries where user_id = v_user and ended_at is null;

  if p_action = 'start' then
    if v_entry is null then
      insert into public.time_entries (user_id, started_at, updated_at) values (v_user, v_now, v_now);
    end if;
  elsif p_action not in ('break_start', 'break_end', 'stop') then
    raise exception 'Unbekannte Aktion.';
  elsif v_entry is not null then
    if p_action = 'break_start' then
      insert into public.breaks (entry_id, started_at) values (v_entry, v_now)
        on conflict (entry_id) where ended_at is null do nothing;
    else
      update public.breaks set ended_at = v_now where entry_id = v_entry and ended_at is null;
    end if;
    update public.time_entries
       set updated_at = v_now, ended_at = case when p_action = 'stop' then v_now end
     where id = v_entry;
  end if;
  return public.get_state();
end $$;

-- Korrigieren -----------------------------------------------------------------

-- p_id null: Nachtrag. p_expected: updated_at beim Öffnen, schützt vor dem
-- Überschreiben einer Änderung von einem anderen Gerät.
create function public.save_entry(
  p_id uuid, p_expected timestamptz, p_started_at timestamptz, p_ended_at timestamptz, p_note text, p_breaks jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.lock_owner();
  v_now timestamptz := clock_timestamp();
  v_entry public.time_entries;
  v_old jsonb;
  v_new jsonb;
  v_id uuid := p_id;
  b record;
begin
  if p_started_at is null then raise exception 'Bitte einen Beginn angeben.'; end if;
  if p_id is not null then
    select * into v_entry from public.time_entries where id = p_id and user_id = v_user;
    if not found then raise exception 'Der Eintrag existiert nicht mehr.'; end if;
    if v_entry.updated_at is distinct from p_expected then
      raise exception 'Der Eintrag wurde inzwischen geändert. Bitte neu öffnen.';
    end if;
    v_old := private.entry_json(v_entry);
  end if;
  if p_ended_at is null and (p_id is null or v_entry.ended_at is not null) then
    raise exception 'Bitte ein Ende angeben.';
  end if;
  if p_started_at > v_now or p_ended_at > v_now then
    raise exception 'Zeiten in der Zukunft sind nicht möglich.';
  end if;
  if private.minute(p_ended_at) < private.minute(p_started_at)
     or (p_id is null and private.minute(p_ended_at) = private.minute(p_started_at)) then
    raise exception 'Das Ende muss nach dem Beginn liegen.';
  end if;

  for b in select * from jsonb_to_recordset(coalesce(p_breaks, '[]'::jsonb)) as x(started_at timestamptz, ended_at timestamptz) loop
    if b.started_at is null or (b.ended_at is null and p_ended_at is not null) then
      raise exception 'Bitte bei jeder Pause Beginn und Ende angeben.';
    end if;
    if private.minute(b.ended_at) < private.minute(b.started_at) then
      raise exception 'Das Ende einer Pause muss nach ihrem Beginn liegen.';
    end if;
    if private.minute(b.started_at) < private.minute(p_started_at)
       or private.minute(coalesce(b.ended_at, b.started_at)) > private.minute(coalesce(p_ended_at, v_now)) then
      raise exception 'Pausen müssen innerhalb des Eintrags liegen.';
    end if;
  end loop;

  begin
    if p_id is null then
      insert into public.time_entries (user_id, started_at, ended_at, note, is_manual, updated_at)
      values (v_user, p_started_at, p_ended_at, coalesce(p_note, ''), true, v_now) returning id into v_id;
    else
      delete from public.breaks where entry_id = p_id;
      update public.time_entries
         set started_at = p_started_at, ended_at = p_ended_at, note = coalesce(p_note, ''), updated_at = v_now
       where id = p_id;
    end if;
  exception when exclusion_violation then
    raise exception 'Der Eintrag überschneidet sich mit einem anderen Eintrag.';
  end;
  begin
    insert into public.breaks (entry_id, started_at, ended_at)
    select v_id, x.started_at, x.ended_at
      from jsonb_to_recordset(coalesce(p_breaks, '[]'::jsonb)) as x(started_at timestamptz, ended_at timestamptz);
  exception when exclusion_violation or unique_violation then
    raise exception 'Pausen dürfen sich nicht überschneiden.';
  end;

  if p_id is not null then
    select private.entry_json(e) into v_new from public.time_entries e where e.id = p_id;
    if v_new - 'updated_at' is distinct from v_old - 'updated_at' then
      insert into public.entry_history (entry_id, action, old_values) values (p_id, 'update', v_old);
    end if;
    -- Nur eine Notiz zu ergänzen gilt nicht als geänderte Zeit.
    if v_new - 'updated_at' - 'note' is distinct from v_old - 'updated_at' - 'note' then
      update public.time_entries set is_edited = true where id = p_id;
    end if;
  end if;
  return v_id;
end $$;

create function public.delete_entry(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  insert into public.entry_history (entry_id, action, old_values)
  select e.id, 'delete', private.entry_json(e) from public.time_entries e where e.id = p_id and e.user_id = v_user;
  delete from public.time_entries where id = p_id and user_id = v_user;
end $$;

-- Einstellungen ---------------------------------------------------------------

create function public.set_day_off(p_on boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  update public.profiles set day_off_date = case when p_on then private.berlin_today() end where id = v_user;
end $$;

create function public.save_reminder(
  p_type public.reminder_type, p_enabled boolean, p_weekdays int[], p_time time, p_duration int
) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  update public.reminders
     set enabled = p_enabled, weekdays = p_weekdays, "time" = p_time, duration_minutes = p_duration
   where user_id = v_user and type = p_type;
end $$;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  insert into public.push_subscriptions (user_id, endpoint, keys)
  values (v_user, p_endpoint, jsonb_build_object('p256dh', p_p256dh, 'auth', p_auth))
  on conflict (endpoint) do update set user_id = excluded.user_id, keys = excluded.keys;
end $$;

create function public.delete_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = v_user;
end $$;

-- Ausführungsrechte: nur angemeldete Konten, nie anonym -------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public;
grant usage on schema private to authenticated, service_role;
grant execute on function private.my_role(), private.berlin_today(), private.entry_json(public.time_entries) to authenticated;
grant execute on function
  public.get_entries(date, date), public.get_state(), public.get_reminders(), public.stamp(text),
  public.save_entry(uuid, timestamptz, timestamptz, timestamptz, text, jsonb), public.delete_entry(uuid),
  public.set_day_off(boolean), public.save_reminder(public.reminder_type, boolean, int[], time, int),
  public.save_push_subscription(text, text, text), public.delete_push_subscription(text)
to authenticated;
