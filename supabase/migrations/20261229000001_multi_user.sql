-- Mehrere Nutzer: Jeder kann sich registrieren und erfasst seine eigenen Zeiten.
-- Wer seine Zeiten zeigen will, lädt andere per E-Mail-Adresse zum Mitlesen ein.
-- Mitlesende sehen Einträge und Pausen (und damit auch den Export), aber weder den
-- Änderungsverlauf noch Erinnerungen oder Geräte. Geschrieben wird weiterhin nur
-- über Funktionen, und jede schreibt ausschließlich in das eigene Konto.

-- Freigabeliste und Rollen fallen weg ------------------------------------------

drop trigger if exists guard_new_user on auth.users;
drop function if exists private.guard_new_user();
drop table if exists private.allowed_accounts;

drop policy read_profiles on public.profiles;
drop policy read_entries on public.time_entries;
drop policy read_breaks on public.breaks;
drop policy read_history on public.entry_history;
drop policy read_reminders on public.reminders;

drop function public.get_state();
drop function public.get_entries(date, date);
drop function private.my_role();

alter table public.profiles drop column role;
drop type public.user_role;

-- Das Protokoll braucht einen Besitzer, damit nur er es lesen kann.
alter table public.entry_history add column user_id uuid references public.profiles (id) on delete cascade;
update public.entry_history h set user_id = e.user_id from public.time_entries e where e.id = h.entry_id;
-- Gelöschte Einträge stammen alle von der bisherigen einzigen Nutzerin.
update public.entry_history set user_id = (select id from public.profiles order by id limit 1) where user_id is null;
delete from public.entry_history where user_id is null;
alter table public.entry_history alter column user_id set not null;
create index entry_history_user on public.entry_history (user_id);

create index time_entries_user_started on public.time_entries (user_id, started_at);

-- Mitlesen ----------------------------------------------------------------------

-- Eine Einladung gilt für eine E-Mail-Adresse. Sie wird wirksam, sobald das Konto
-- mit genau dieser (bestätigten) Adresse sie annimmt.
create table public.viewers (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  viewer_id uuid references public.profiles (id) on delete cascade,
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (owner_id, email),
  check ((viewer_id is null) = (accepted_at is null))
);
create unique index viewers_once on public.viewers (owner_id, viewer_id);
create index viewers_viewer on public.viewers (viewer_id);
create index viewers_email on public.viewers (email);
alter table public.viewers enable row level security;
revoke all on public.viewers from anon, authenticated;
grant all on public.viewers to service_role;
-- Keine Policy: Clients lesen und ändern Einladungen nur über die Funktionen unten.

create function private.my_email() returns text
language sql stable security definer set search_path = ''
as $$ select lower(email) from auth.users where id = (select auth.uid()) $$;

-- Darf das angemeldete Konto die Zeiten von p_owner sehen?
create function private.can_read(p_owner uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_owner = (select auth.uid()) or exists (
    select 1 from public.viewers v
     where v.owner_id = p_owner and v.viewer_id = (select auth.uid()))
$$;

-- Wessen Zeiten soll gelesen werden? Ohne Angabe die eigenen; fremde nur mit Freigabe.
create function private.target(p_user uuid) returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare v_id uuid := coalesce(p_user, (select auth.uid()));
begin
  if v_id is null or not private.can_read(v_id) then
    raise exception 'Keine Berechtigung für diese Zeiten.' using errcode = '42501';
  end if;
  return v_id;
end $$;

-- Sperrt das eigene Profil, damit parallele Aufrufe (Doppeltipp, zwei Geräte)
-- nacheinander laufen. Schreiben geht immer nur ins eigene Konto.
create or replace function private.lock_owner() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from public.profiles where id = (select auth.uid()) for update;
  if v_id is null then
    raise exception 'Bitte zuerst anmelden.' using errcode = '42501';
  end if;
  return v_id;
end $$;

-- Lesen -------------------------------------------------------------------------

create policy read_profiles on public.profiles for select to authenticated using ((select private.can_read(id)));
create policy read_entries on public.time_entries for select to authenticated using ((select private.can_read(user_id)));
create policy read_breaks on public.breaks for select to authenticated using (
  exists (select 1 from public.time_entries e where e.id = entry_id and (select private.can_read(e.user_id))));
create policy read_history on public.entry_history for select to authenticated using (user_id = (select auth.uid()));
create policy read_reminders on public.reminders for select to authenticated using (user_id = (select auth.uid()));

create function public.get_entries(p_from date, p_to date, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_user uuid := private.target(p_user);
begin
  return (
    select jsonb_build_object('now', clock_timestamp(), 'entries', coalesce(
      jsonb_agg(private.entry_json(e) order by e.started_at), '[]'::jsonb))
      from public.time_entries e
     where e.user_id = v_user
       and e.started_at >= (p_from::timestamp at time zone 'Europe/Berlin')
       and e.started_at < ((p_to + 1)::timestamp at time zone 'Europe/Berlin'));
end $$;

-- Einträge von heute und ein eventuell noch laufender von gestern, dazu die Konten,
-- zwischen denen die App umschalten kann.
create function public.get_state(p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_user uuid := private.target(p_user);
begin
  return jsonb_build_object(
    'now', clock_timestamp(),
    'me', v_me,
    'user_id', v_user,
    'own', v_user = v_me,
    'name', (select name from public.profiles where id = v_user),
    'day_off', coalesce((select day_off_date = private.berlin_today() from public.profiles where id = v_user), false),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
        from public.viewers v join public.profiles p on p.id = v.owner_id
       where v.viewer_id = v_me), '[]'::jsonb),
    'invitations', (select count(*) from public.viewers where viewer_id is null and email = private.my_email()),
    'entries', coalesce((
      select jsonb_agg(private.entry_json(e) order by e.started_at) from public.time_entries e
       where e.user_id = v_user
         and (e.ended_at is null
          or e.started_at >= (private.berlin_today()::timestamp at time zone 'Europe/Berlin'))), '[]'::jsonb));
end $$;

create or replace function public.get_reminders() returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', type, 'enabled', enabled, 'weekdays', weekdays,
    'time', to_char("time", 'HH24:MI'), 'duration_minutes', duration_minutes) order by type), '[]'::jsonb)
    from public.reminders where user_id = (select auth.uid())
$$;

-- Protokoll mit Besitzer ----------------------------------------------------------

-- save_entry und delete_entry schreiben ins Protokoll; der Besitzer ergibt sich
-- aus dem Eintrag, damit die bestehenden Funktionen unverändert bleiben.
create function private.history_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.user_id is null then
    new.user_id := coalesce((select user_id from public.time_entries where id = new.entry_id), (select auth.uid()));
  end if;
  return new;
end $$;
create trigger history_owner before insert on public.entry_history
  for each row execute function private.history_owner();

-- Profil ---------------------------------------------------------------------------

create function public.set_name(p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'Bitte einen Namen mit höchstens 80 Zeichen angeben.';
  end if;
  update public.profiles set name = btrim(p_name) where id = v_user;
end $$;

-- Einladungen ---------------------------------------------------------------------

-- Was das angemeldete Konto teilt, wer es eingeladen hat und wem es zusieht.
create function public.get_sharing() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'viewers', coalesce((
      select jsonb_agg(jsonb_build_object('email', v.email, 'name', p.name, 'accepted', v.accepted_at is not null)
                       order by v.accepted_at is null, v.invited_at)
        from public.viewers v left join public.profiles p on p.id = v.viewer_id
       where v.owner_id = (select auth.uid())), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('owner_id', v.owner_id, 'name', p.name) order by v.invited_at)
        from public.viewers v join public.profiles p on p.id = v.owner_id
       where v.viewer_id is null and v.email = private.my_email()), '[]'::jsonb),
    'watching', coalesce((
      select jsonb_agg(jsonb_build_object('owner_id', v.owner_id, 'name', p.name) order by p.name)
        from public.viewers v join public.profiles p on p.id = v.owner_id
       where v.viewer_id = (select auth.uid())), '[]'::jsonb))
$$;

create function public.invite_viewer(p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.lock_owner();
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Bitte eine gültige E-Mail-Adresse angeben.';
  end if;
  if v_email = private.my_email() then
    raise exception 'Die eigene Adresse lässt sich nicht einladen.';
  end if;
  if (select count(*) from public.viewers where owner_id = v_user) >= 20 then
    raise exception 'Höchstens 20 Personen können mitlesen.';
  end if;
  insert into public.viewers (owner_id, email) values (v_user, v_email) on conflict do nothing;
end $$;

-- Nimmt eine Einladung zurück oder beendet das Mitlesen.
create function public.remove_viewer(p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  delete from public.viewers where owner_id = v_user and email = lower(btrim(coalesce(p_email, '')));
end $$;

create function public.accept_invitation(p_owner uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  update public.viewers set viewer_id = v_user, accepted_at = now()
   where owner_id = p_owner and viewer_id is null and email = private.my_email();
  if not found then raise exception 'Diese Einladung gibt es nicht mehr.'; end if;
end $$;

-- Lehnt eine Einladung ab oder hört auf, bei jemandem mitzulesen.
create function public.leave_owner(p_owner uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := private.lock_owner();
begin
  delete from public.viewers
   where owner_id = p_owner and (viewer_id = v_user or (viewer_id is null and email = private.my_email()));
end $$;

-- Neue Konten ------------------------------------------------------------------------

-- Jedes Konto bekommt ein Profil und die vier Erinnerungen (ausgeschaltet).
-- Den Namen gibt die App bei der Registrierung mit, sonst der Teil vor dem @.
create or replace function private.setup_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), split_part(coalesce(new.email, ''), '@', 1)), 80));
  insert into public.reminders (user_id, type, "time", duration_minutes) values
    (new.id, 'begin_missing', '08:30', null),
    (new.id, 'break_due', null, 360),
    (new.id, 'break_running', null, 45),
    (new.id, 'stop_missing', '19:00', null);
  return new;
end $$;
revoke execute on function private.setup_new_user() from public;

-- Erinnerungen jetzt für alle Konten --------------------------------------------------

create or replace function public.claim_due_reminders(p_now timestamptz default now())
returns table (reminder_id uuid, occasion_key text, type public.reminder_type, user_id uuid)
language sql security definer set search_path = ''
as $$
  with active as (
    select r.*, p.day_off_date, (p_now at time zone 'Europe/Berlin')::date as today
      from public.reminders r
      join public.profiles p on p.id = r.user_id
     where r.enabled
       and p.day_off_date is distinct from (p_now at time zone 'Europe/Berlin')::date
       and exists (select 1 from public.push_subscriptions s where s.user_id = r.user_id)
  ),
  running as (
    select e.id, e.user_id, e.started_at,
           extract(isodow from e.started_at at time zone 'Europe/Berlin')::int as weekday,
           (select b.started_at from public.breaks b where b.entry_id = e.id and b.ended_at is null) as break_since,
           greatest(e.started_at, (select max(b.ended_at) from public.breaks b where b.entry_id = e.id)) as working_since
      from public.time_entries e where e.ended_at is null
  ),
  due as (
    select a.id, a.type, a.user_id, to_char(d.day, 'YYYY-MM-DD') || ' ' || to_char(a."time", 'HH24:MI') as occasion
      from active a
      cross join lateral (values (a.today), (a.today - 1)) as d (day)
     where a.type in ('begin_missing', 'stop_missing')
       and a.day_off_date is distinct from d.day
       and extract(isodow from d.day)::int = any (a.weekdays)
       and p_now >= (d.day + a."time") at time zone 'Europe/Berlin'
       and p_now < (d.day + a."time") at time zone 'Europe/Berlin' + interval '10 minutes'
       and case a.type
             when 'stop_missing' then exists (select 1 from running r where r.user_id = a.user_id)
             else not exists (
               select 1 from public.time_entries e
                where e.user_id = a.user_id
                  and (e.ended_at is null or (e.started_at at time zone 'Europe/Berlin')::date = d.day))
           end
    union all
    select a.id, a.type, a.user_id, r.id || ' ' || extract(epoch from r.working_since)
      from active a join running r on r.user_id = a.user_id
     where a.type = 'break_due' and r.break_since is null and r.weekday = any (a.weekdays)
       and p_now >= r.working_since + make_interval(mins => a.duration_minutes)
    union all
    select a.id, a.type, a.user_id, r.id || ' ' || extract(epoch from r.break_since)
      from active a join running r on r.user_id = a.user_id
     where a.type = 'break_running' and r.weekday = any (a.weekdays)
       and p_now >= r.break_since + make_interval(mins => a.duration_minutes)
  ),
  claimed as (
    insert into public.reminder_log as l (reminder_id, occasion_key, sent_at)
    select due.id, due.occasion, p_now from due
    on conflict do nothing
    returning l.reminder_id, l.occasion_key
  )
  select c.reminder_id, c.occasion_key, due.type, due.user_id
    from claimed c join due on due.id = c.reminder_id and due.occasion = c.occasion_key
$$;

-- Ausführungsrechte ----------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public;
grant execute on function private.can_read(uuid), private.berlin_today(), private.entry_json(public.time_entries) to authenticated;
grant execute on function
  public.get_entries(date, date, uuid), public.get_state(uuid), public.get_reminders(), public.stamp(text),
  public.save_entry(uuid, timestamptz, timestamptz, timestamptz, text, jsonb), public.delete_entry(uuid),
  public.set_day_off(boolean), public.save_reminder(public.reminder_type, boolean, int[], time, int),
  public.save_push_subscription(text, text, text), public.delete_push_subscription(text),
  public.set_name(text), public.get_sharing(), public.invite_viewer(text), public.remove_viewer(text),
  public.accept_invitation(uuid), public.leave_owner(uuid)
to authenticated;
-- claim_due_reminders und check_cron_secret behalten ihr Recht für service_role.
