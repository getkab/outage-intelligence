-- Outage Intelligence: access hardening, collector rules and data retention.

-- 1. Public access. The public key may read only the columns the board shows, and can never write.
--    Supabase grants every privilege on new tables to anon and authenticated by default; row level security blocked writes,
--    but the grants themselves are removed here as a second layer, and future tables start with no access.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

grant select (id, slug, name, category, priority, has_public_source) on public.vendors to anon, authenticated;
grant select (id, vendor_id, label, status_page_url, feed_url, kind, interval_minutes, last_attempt_at, last_success_at,
              last_http_status, last_response_ms, last_error, consecutive_failures, verified_on) on public.vendor_sources to anon, authenticated;
grant select (vendor_id, name, group_name, status, last_seen_at) on public.vendor_services to anon, authenticated;
grant select (source_id, vendor_id, status, description, basis, observed_at) on public.source_status to anon, authenticated;
grant select (id, vendor_id, source_id, is_maintenance, title, severity, lifecycle, affected, source_url, vendor_started_at,
              first_observed_at, last_observed_at, vendor_updated_at, resolved_at, scheduled_for, scheduled_until) on public.incidents to anon, authenticated;
grant select (incident_id, external_id, lifecycle, body, posted_at) on public.incident_updates to anon, authenticated;
grant select (id, started_at, finished_at, sources_attempted, sources_succeeded, sources_failed) on public.collector_runs to anon, authenticated;
grant select on public.kev_entries to anon, authenticated;
grant select on public.health_snapshots to anon, authenticated;
-- collector_lock: no access at all for the public key.

-- 2. Collector rules.
create or replace function public.ingest_source(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := (p->>'source_id')::uuid;
  vid uuid;
  ok boolean := coalesce((p->>'ok')::boolean, false);
  inc jsonb;
  iid uuid;
  is_res boolean;
  link text;
begin
  select vendor_id into vid from vendor_sources where id = sid;
  if vid is null then return; end if;

  update vendor_sources set
    last_attempt_at = now(),
    last_http_status = nullif(p->>'http_status','')::int,
    last_response_ms = nullif(p->>'response_ms','')::int,
    last_error = case when ok then null else left(coalesce(p->>'error','unknown error'), 500) end,
    consecutive_failures = case when ok then 0 else consecutive_failures + 1 end,
    last_success_at = case when ok then now() else last_success_at end,
    etag = case when ok and p ? 'etag' then p->>'etag' else etag end,
    last_modified = case when ok and p ? 'last_modified' then p->>'last_modified' else last_modified end
  where id = sid;

  if not ok then return; end if;

  if coalesce((p->>'not_modified')::boolean, false) then
    -- Unchanged since the last check: everything the vendor listed is still listed.
    update source_status set observed_at = now() where source_id = sid;
    update incidents set last_observed_at = now() where source_id = sid and resolved_at is null;
    update vendor_services set last_seen_at = now() where source_id = sid;
    return;
  end if;

  insert into source_status(source_id, vendor_id, status, description, basis, observed_at)
  values (sid, vid, (p->'status'->>'level')::status_level, left(p->'status'->>'description', 300), coalesce(p->'status'->>'basis','component'), now())
  on conflict (source_id) do update set status = excluded.status, description = excluded.description, basis = excluded.basis, observed_at = now();

  insert into vendor_services(vendor_id, source_id, external_id, name, group_name, status, status_raw, last_changed_at, last_seen_at)
  select vid, sid, c->>'external_id', left(c->>'name', 200), left(c->>'group_name', 200), (c->>'status')::status_level, c->>'status_raw', now(), now()
  from jsonb_array_elements(coalesce(p->'components', '[]'::jsonb)) c
  on conflict (source_id, external_id) do update set
    name = excluded.name,
    group_name = excluded.group_name,
    last_changed_at = case when vendor_services.status is distinct from excluded.status then now() else vendor_services.last_changed_at end,
    status = excluded.status,
    status_raw = excluded.status_raw,
    last_seen_at = now();

  -- Components the vendor has removed from its status page for 7 days are deleted.
  delete from vendor_services where source_id = sid and last_seen_at < now() - interval '7 days';

  for inc in select * from jsonb_array_elements(coalesce(p->'incidents', '[]'::jsonb)) loop
    is_res := coalesce((inc->>'resolved')::boolean, false);
    -- Links are stored only when they are plain https addresses.
    link := case when inc->>'source_url' ~* '^https://[^\s"<>]+$' then left(inc->>'source_url', 2000) end;
    insert into incidents(vendor_id, source_id, external_id, is_maintenance, title, severity, lifecycle, affected, source_url,
                          vendor_started_at, vendor_updated_at, resolved_at, scheduled_for, scheduled_until)
    values (vid, sid, inc->>'external_id', coalesce((inc->>'is_maintenance')::boolean, false), left(inc->>'title', 300),
            (inc->>'severity')::status_level, (inc->>'lifecycle')::incident_lifecycle, left(inc->>'affected', 500), link,
            nullif(inc->>'vendor_started_at','')::timestamptz, nullif(inc->>'vendor_updated_at','')::timestamptz,
            case when is_res then coalesce(nullif(inc->>'vendor_updated_at','')::timestamptz, now()) end,
            nullif(inc->>'scheduled_for','')::timestamptz, nullif(inc->>'scheduled_until','')::timestamptz)
    on conflict (source_id, external_id) do update set
      title = excluded.title,
      severity = excluded.severity,
      lifecycle = excluded.lifecycle,
      affected = excluded.affected,
      source_url = excluded.source_url,
      vendor_updated_at = excluded.vendor_updated_at,
      last_observed_at = now(),
      resolved_at = case when excluded.resolved_at is not null then coalesce(incidents.resolved_at, excluded.resolved_at) else null end,
      scheduled_for = excluded.scheduled_for,
      scheduled_until = excluded.scheduled_until
    returning id into iid;

    insert into incident_updates(incident_id, external_id, lifecycle, body, posted_at)
    select iid, u->>'external_id', u->>'lifecycle', left(u->>'body', 4000), nullif(u->>'posted_at','')::timestamptz
    from jsonb_array_elements(coalesce(inc->'updates', '[]'::jsonb)) u
    on conflict (incident_id, external_id) do update set body = excluded.body, lifecycle = excluded.lifecycle;
  end loop;

  if coalesce((p->>'full_incident_list')::boolean, false) then
    -- A full list means anything open in the database but missing from the vendor list has been resolved by the vendor.
    update incidents set
      resolved_at = now(),
      lifecycle = case when is_maintenance then 'completed'::incident_lifecycle else 'resolved'::incident_lifecycle end
    where source_id = sid and resolved_at is null
      and external_id not in (select e->>'external_id' from jsonb_array_elements(coalesce(p->'incidents', '[]'::jsonb)) e);
  else
    -- Feeds list only recent items. An open item missing from a working feed for 24 hours has been withdrawn or closed by the vendor.
    update incidents set
      resolved_at = now(),
      lifecycle = case when is_maintenance then 'completed'::incident_lifecycle else 'resolved'::incident_lifecycle end
    where source_id = sid and resolved_at is null and last_observed_at < now() - interval '24 hours';
  end if;
end $$;
revoke all on function public.ingest_source(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_source(jsonb) to service_role;

-- Links already stored that are not plain https addresses are removed.
update public.incidents set source_url = null where source_url is not null and source_url !~* '^https://[^\s"<>]+$';

-- 3. Retention: collector run history is kept 30 days, resolved incidents (with their updates) 90 days.
create or replace function public.purge_history() returns void
language sql security definer set search_path = public as $$
  delete from collector_runs where started_at < now() - interval '30 days';
  delete from incidents where not is_maintenance and resolved_at < now() - interval '90 days';
$$;
revoke all on function public.purge_history() from public, anon, authenticated;
select cron.schedule('purge-history', '53 8 * * *', $$ select public.purge_history(); $$);

-- 4. The collector address is read from the vault secret "project_url" (for example https://YOUR-REF.supabase.co),
--    so no project reference is written into the schedule. Create that secret before applying this migration to a new project.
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

-- 5. Unused index (Supabase performance advisor).
drop index if exists public.incidents_last_observed_at_idx;
