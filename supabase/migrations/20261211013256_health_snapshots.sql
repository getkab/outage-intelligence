-- Outage Intelligence: 24 hour health trend. Exported from the live project (migration 20261211013256).
create table public.health_snapshots (
  taken_at timestamptz primary key default now(),
  operational integer not null, degraded integer not null, partial_outage integer not null, major_outage integer not null,
  maintenance integer not null, monitored integer not null, open_incidents integer not null
);
alter table public.health_snapshots enable row level security;
create policy "public read" on public.health_snapshots for select to anon, authenticated using (true);

-- One row per run: how many vendors sit in each state, counting only sources that succeeded recently.
create or replace function public.take_health_snapshot() returns void
language sql security definer set search_path = public as $$
  with v as (
    select s.vendor_id,
      max(case st.status when 'major_outage' then 5 when 'partial_outage' then 4 when 'degraded' then 3 when 'maintenance' then 2 else 0 end) r
    from vendor_sources s join source_status st on st.source_id = s.id
    where s.kind <> 'none' and s.last_success_at > now() - make_interval(mins => greatest(s.interval_minutes * 3, 20))
    group by s.vendor_id
  )
  insert into health_snapshots(taken_at, operational, degraded, partial_outage, major_outage, maintenance, monitored, open_incidents)
  select date_trunc('minute', now()),
    count(*) filter (where r = 0), count(*) filter (where r = 3), count(*) filter (where r = 4), count(*) filter (where r = 5), count(*) filter (where r = 2), count(*),
    (select count(*) from incidents where resolved_at is null and not is_maintenance and severity in ('degraded','partial_outage','major_outage'))
  from v
  on conflict (taken_at) do nothing;
  delete from health_snapshots where taken_at < now() - interval '30 days';
$$;
revoke all on function public.take_health_snapshot() from public, anon, authenticated;
