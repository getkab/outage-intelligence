-- Outage Intelligence: core schema. Exported from the live project (migration 20261211002355).
create type status_level as enum ('operational','degraded','partial_outage','major_outage','maintenance','unknown');
create type incident_lifecycle as enum ('investigating','identified','monitoring','recovering','resolved','scheduled','in_progress','completed');
create type source_kind as enum ('statuspage_v2','rss','atom','json_custom','none');

create table vendors (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  category text not null,
  parent_vendor_id uuid references vendors(id) on delete set null,
  priority smallint not null default 2 check (priority between 1 and 3),
  has_public_source boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);

create table vendor_sources (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  label text not null default '',
  status_page_url text not null,
  feed_url text,
  kind source_kind not null default 'none',
  enabled boolean not null default true,
  interval_minutes integer not null default 15 check (interval_minutes >= 5),
  etag text,
  last_modified text,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_http_status integer,
  last_response_ms integer,
  last_error text,
  consecutive_failures integer not null default 0,
  verified_on date,
  created_at timestamptz not null default now(),
  unique (vendor_id, status_page_url)
);

create table vendor_services (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  source_id uuid not null references vendor_sources(id) on delete cascade,
  external_id text not null,
  name text not null,
  group_name text,
  status status_level not null default 'unknown',
  status_raw text,
  last_changed_at timestamptz,
  last_seen_at timestamptz not null default now(),
  unique (source_id, external_id)
);

create table source_status (
  source_id uuid primary key references vendor_sources(id) on delete cascade,
  vendor_id uuid not null references vendors(id) on delete cascade,
  status status_level not null default 'unknown',
  description text,
  observed_at timestamptz not null default now()
);

create table incidents (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  source_id uuid not null references vendor_sources(id) on delete cascade,
  external_id text not null,
  is_maintenance boolean not null default false,
  title text not null,
  severity status_level not null default 'unknown',
  lifecycle incident_lifecycle not null default 'investigating',
  affected text,
  source_url text,
  vendor_started_at timestamptz,
  first_observed_at timestamptz not null default now(),
  last_observed_at timestamptz not null default now(),
  vendor_updated_at timestamptz,
  resolved_at timestamptz,
  scheduled_for timestamptz,
  scheduled_until timestamptz,
  unique (source_id, external_id)
);

create table incident_updates (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references incidents(id) on delete cascade,
  external_id text not null,
  lifecycle text,
  body text,
  posted_at timestamptz,
  unique (incident_id, external_id)
);

create table collector_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  tier text not null,
  sources_attempted integer not null default 0,
  sources_succeeded integer not null default 0,
  sources_failed integer not null default 0,
  error text
);

create table collector_lock (
  name text primary key,
  locked_until timestamptz not null
);

create table kev_entries (
  cve_id text primary key,
  vendor_project text,
  product text,
  vulnerability_name text,
  date_added date,
  due_date date,
  known_ransomware text,
  short_description text,
  fetched_at timestamptz not null default now()
);

create index on vendor_sources (vendor_id);
create index on vendor_services (vendor_id);
create index on vendor_services (source_id);
create index on source_status (vendor_id);
create index on incidents (vendor_id);
create index on incidents (resolved_at) where resolved_at is null;
create index on incidents (last_observed_at desc);
create index on incident_updates (incident_id, posted_at desc);
create index on collector_runs (started_at desc);
create index on vendors (parent_vendor_id);

alter table vendors enable row level security;
alter table vendor_sources enable row level security;
alter table vendor_services enable row level security;
alter table source_status enable row level security;
alter table incidents enable row level security;
alter table incident_updates enable row level security;
alter table collector_runs enable row level security;
alter table collector_lock enable row level security;
alter table kev_entries enable row level security;

-- Public data is read only for everyone. Only the service role (server side collector) can write.
create policy "public read" on vendors for select to anon, authenticated using (true);
create policy "public read" on vendor_sources for select to anon, authenticated using (true);
create policy "public read" on vendor_services for select to anon, authenticated using (true);
create policy "public read" on source_status for select to anon, authenticated using (true);
create policy "public read" on incidents for select to anon, authenticated using (true);
create policy "public read" on incident_updates for select to anon, authenticated using (true);
create policy "public read" on collector_runs for select to anon, authenticated using (true);
create policy "public read" on kev_entries for select to anon, authenticated using (true);
-- collector_lock has no policy: service role only.
