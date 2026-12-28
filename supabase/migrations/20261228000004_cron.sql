-- Nur für Supabase (pg_cron, pg_net, Vault). Das Geheimnis entsteht in der
-- Datenbank selbst und liegt verschlüsselt im Vault, nie im Repository.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret');

create function public.check_cron_secret(p_secret text) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from vault.decrypted_secrets where name = 'cron_secret' and decrypted_secret = p_secret) $$;
revoke execute on function public.check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text) to service_role;

select cron.schedule('send-reminders', '* * * * *', $$
  select net.http_post(
    url := 'https://tcfxxnehatzglxzaboan.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000)
$$);

-- Das Cron-Protokoll wächst sonst um 1440 Zeilen am Tag.
select cron.schedule('clean-cron-log', '17 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '3 days'
$$);
