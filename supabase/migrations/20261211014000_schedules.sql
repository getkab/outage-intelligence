-- Outage Intelligence: scheduled jobs. Matches the live project's pg_cron jobs.
-- The collector secret and the project address are both read from the vault at run time, so nothing project specific is stored here.
-- Before applying to a new project, create the vault secret "project_url" with the project's address, for example:
--   select vault.create_secret('https://YOUR-REF.supabase.co', 'project_url', 'Base address used by the scheduled collector calls');
select cron.schedule('collect-vendor-status', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='project_url') || '/functions/v1/collect',
    headers := jsonb_build_object('Content-Type','application/json','x-collector-secret',(select decrypted_secret from vault.decrypted_secrets where name='collector_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
$$);

select cron.schedule('collect-cisa-kev', '17 9 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='project_url') || '/functions/v1/collect?task=kev',
    headers := jsonb_build_object('Content-Type','application/json','x-collector-secret',(select decrypted_secret from vault.decrypted_secrets where name='collector_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
$$);

-- Maintenance windows that ended more than two days ago are removed daily (approved December 10, 2026).
select cron.schedule('purge-finished-maintenance', '41 8 * * *', $$
  delete from public.incidents where is_maintenance and (scheduled_until < now() - interval '2 days' or resolved_at < now() - interval '2 days');
$$);

select cron.schedule('health-snapshot', '2-59/15 * * * *', $$ select public.take_health_snapshot(); $$);
