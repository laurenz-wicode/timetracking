-- Konten: nur vorab freigegebene E-Mail-Adressen können überhaupt entstehen.
-- Das gilt auch dann, wenn die Registrierung in Supabase versehentlich an ist.
-- Freigeben: insert into private.allowed_accounts values ('mail@…', 'Name', 'owner');

create table private.allowed_accounts (
  email text primary key check (email = lower(email)),
  name text not null,
  role public.user_role not null unique
);
alter table private.allowed_accounts enable row level security;

create function private.guard_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from private.allowed_accounts where email = lower(new.email)) then
    raise exception 'Registrierung ist abgeschaltet.' using errcode = '42501';
  end if;
  return new;
end $$;

create function private.setup_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_role public.user_role;
begin
  insert into public.profiles (id, name, role)
  select new.id, name, role from private.allowed_accounts where email = lower(new.email)
  returning role into v_role;
  if v_role = 'owner' then
    insert into public.reminders (user_id, type, "time", duration_minutes) values
      (new.id, 'begin_missing', '08:30', null),
      (new.id, 'break_due', null, 360),
      (new.id, 'break_running', null, 45),
      (new.id, 'stop_missing', '19:00', null);
  end if;
  return new;
end $$;

revoke execute on function private.guard_new_user(), private.setup_new_user() from public;

create trigger guard_new_user before insert on auth.users
  for each row execute function private.guard_new_user();
create trigger setup_new_user after insert on auth.users
  for each row execute function private.setup_new_user();
