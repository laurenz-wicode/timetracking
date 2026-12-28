-- Ermittelt fällige Erinnerungen und trägt sie im selben Schritt ins Protokoll ein.
-- Der Primärschlüssel (reminder_id, occasion_key) sorgt für "pro Anlass nur einmal".
-- Uhrzeit-Erinnerungen gelten 10 Minuten lang als fällig: genug Reserve für einen
-- verspäteten Cron-Lauf, ohne abends an einen verpassten Morgen zu erinnern.

create function public.claim_due_reminders(p_now timestamptz default now())
returns table (reminder_id uuid, occasion_key text, type public.reminder_type, user_id uuid)
language sql security definer set search_path = ''
as $$
  with active as (
    select r.*, p.day_off_date, (p_now at time zone 'Europe/Berlin')::date as today
      from public.reminders r
      join public.profiles p on p.id = r.user_id and p.role = 'owner'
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

revoke execute on function public.claim_due_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(timestamptz) to service_role;
