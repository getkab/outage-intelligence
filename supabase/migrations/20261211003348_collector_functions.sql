-- Outage Intelligence: collector support. Exported from the live project (migration 20261211003348).
-- pg_net now lives in the extensions schema; see 20261211020000_move_pg_net.sql.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table source_status add column basis text not null default 'component';

-- Collector secret is generated inside the database and never leaves it.
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'collector_secret', 'Shared secret between pg_cron and the collect edge function');

create or replace function public.check_collector_secret(p text) returns boolean
language sql security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'collector_secret' and decrypted_secret = p and length(p) >= 32);
$$;

create or replace function public.try_collector_lock(p_name text, p_seconds integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into collector_lock(name, locked_until) values (p_name, now() + make_interval(secs => p_seconds))
  on conflict (name) do update set locked_until = excluded.locked_until
  where collector_lock.locked_until < now();
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.release_collector_lock(p_name text) returns void
language sql security definer set search_path = public as $$
  update collector_lock set locked_until = now() where name = p_name;
$$;

create or replace function public.ingest_source(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := (p->>'source_id')::uuid;
  vid uuid;
  ok boolean := coalesce((p->>'ok')::boolean, false);
  inc jsonb;
  iid uuid;
  is_res boolean;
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
    update source_status set observed_at = now() where source_id = sid;
    update incidents set last_observed_at = now() where source_id = sid and resolved_at is null;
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

  for inc in select * from jsonb_array_elements(coalesce(p->'incidents', '[]'::jsonb)) loop
    is_res := coalesce((inc->>'resolved')::boolean, false);
    insert into incidents(vendor_id, source_id, external_id, is_maintenance, title, severity, lifecycle, affected, source_url,
                          vendor_started_at, vendor_updated_at, resolved_at, scheduled_for, scheduled_until)
    values (vid, sid, inc->>'external_id', coalesce((inc->>'is_maintenance')::boolean, false), left(inc->>'title', 300),
            (inc->>'severity')::status_level, (inc->>'lifecycle')::incident_lifecycle, left(inc->>'affected', 500), inc->>'source_url',
            nullif(inc->>'vendor_started_at','')::timestamptz, nullif(inc->>'vendor_updated_at','')::timestamptz,
            case when is_res then coalesce(nullif(inc->>'vendor_updated_at','')::timestamptz, now()) end,
            nullif(inc->>'scheduled_for','')::timestamptz, nullif(inc->>'scheduled_until','')::timestamptz)
    on conflict (source_id, external_id) do update set
      title = excluded.title,
      severity = excluded.severity,
      lifecycle = excluded.lifecycle,
      affected = excluded.affected,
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

  -- A full list means anything open in the database but missing from the vendor list has been resolved by the vendor.
  if coalesce((p->>'full_incident_list')::boolean, false) then
    update incidents set
      resolved_at = now(),
      lifecycle = case when is_maintenance then 'completed'::incident_lifecycle else 'resolved'::incident_lifecycle end
    where source_id = sid and resolved_at is null
      and external_id not in (select e->>'external_id' from jsonb_array_elements(coalesce(p->'incidents', '[]'::jsonb)) e);
  end if;
end $$;

revoke all on function public.check_collector_secret(text) from public, anon, authenticated;
revoke all on function public.try_collector_lock(text, integer) from public, anon, authenticated;
revoke all on function public.release_collector_lock(text) from public, anon, authenticated;
revoke all on function public.ingest_source(jsonb) from public, anon, authenticated;
grant execute on function public.check_collector_secret(text) to service_role;
grant execute on function public.try_collector_lock(text, integer) to service_role;
grant execute on function public.release_collector_lock(text) to service_role;
grant execute on function public.ingest_source(jsonb) to service_role;
