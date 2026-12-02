-- =====================================================================
-- TIA-DAS : Daet Tourism Impact Assessment and Data Analytics System
-- Subsystem 10 of CONNECT-DAET.ph
-- Migration 1 of 3 : tables, constraints, indexes
-- =====================================================================
-- Privacy rule: no table stores tourists' names, contact details or any
-- other personal identifier. Only aggregated statistics and operational
-- records are kept. Administrator data is limited to what accounts need.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Roles and administrator profiles
-- ---------------------------------------------------------------------
create table public.admin_roles (
  code              text primary key
                    check (code in ('super_admin', 'admin', 'encoder', 'viewer')),
  name              text not null,
  description       text not null,
  can_write         boolean not null default false,
  can_verify        boolean not null default false,
  can_manage_admins boolean not null default false,
  sort_order        int not null default 0
);

insert into public.admin_roles (code, name, description, can_write, can_verify, can_manage_admins, sort_order) values
  ('super_admin', 'Super Administrator', 'Full access, including administrator accounts and system settings.', true, true, true, 1),
  ('admin',       'Tourism Administrator', 'Manages and verifies tourism records, data sources and reports.', true, true, false, 2),
  ('encoder',     'Data Encoder', 'Adds and edits tourism records. Cannot verify records.', true, false, false, 3),
  ('viewer',      'Viewer / Analyst', 'Read-only access to dashboards, analytics and reports.', false, false, false, 4);

create table public.admin_profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null unique,
  full_name     text not null default '' check (char_length(full_name) <= 120),
  position      text check (position is null or char_length(position) <= 120),
  role_code     text not null default 'viewer' references public.admin_roles (code),
  status        text not null default 'pending' check (status in ('active', 'inactive', 'pending')),
  last_login_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index admin_profiles_role_idx on public.admin_profiles (role_code);

-- ---------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------
create table public.destinations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null unique check (char_length(name) between 2 and 150),
  slug           text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  category       text not null check (category in
                   ('beach', 'heritage', 'religious', 'market', 'park', 'nature', 'event_venue', 'government', 'other')),
  barangay       text check (barangay is null or char_length(barangay) <= 100),
  daily_capacity int check (daily_capacity is null or daily_capacity > 0),
  description    text check (description is null or char_length(description) <= 2000),
  notes          text check (notes is null or char_length(notes) <= 2000),
  is_demo        boolean not null default false,
  created_by     uuid references auth.users (id) on delete set null,
  updated_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  archived_at    timestamptz,
  archived_by    uuid references auth.users (id) on delete set null,
  archive_reason text check (archive_reason is null or char_length(archive_reason) <= 500)
);

create table public.data_sources (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name               text not null check (char_length(name) between 2 and 150),
  source_type        text not null check (source_type in ('manual', 'subsystem', 'survey', 'government_agency', 'other')),
  subsystem_number   int check (subsystem_number is null or subsystem_number between 1 and 20),
  description        text check (description is null or char_length(description) <= 1000),
  -- SHA-256 hash of the subsystem API key. The key itself is never stored.
  api_key_hash       text unique,
  api_key_prefix     text,
  api_key_created_at timestamptz,
  last_ingest_at     timestamptz,
  is_active          boolean not null default true,
  created_by         uuid references auth.users (id) on delete set null,
  updated_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Tourism impact records.
-- Every record table shares the same review / archive / audit columns.
-- verification_status : pending -> verified | rejected (admins only)
-- archived_at         : soft delete; records are never hard-deleted
-- is_demo             : true for demonstration data (never official)
-- ---------------------------------------------------------------------

-- A. Tourist arrivals (aggregated counts per destination and date)
create table public.tourist_arrivals (
  id                  uuid primary key default gen_random_uuid(),
  report_date         date not null,
  destination_id      uuid not null references public.destinations (id),
  data_source_id      uuid references public.data_sources (id),
  local_count         int not null default 0 check (local_count >= 0 and local_count <= 1000000),
  foreign_count       int not null default 0 check (foreign_count >= 0 and foreign_count <= 1000000),
  total_count         int generated always as (local_count + foreign_count) stored,
  notes               text check (notes is null or char_length(notes) <= 2000),
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verification_note   text check (verification_note is null or char_length(verification_note) <= 500),
  verified_by         uuid references auth.users (id) on delete set null,
  verified_at         timestamptz,
  is_demo             boolean not null default false,
  created_by          uuid references auth.users (id) on delete set null,
  updated_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  archived_at         timestamptz,
  archived_by         uuid references auth.users (id) on delete set null,
  archive_reason      text check (archive_reason is null or char_length(archive_reason) <= 500)
);
-- One active record per destination, date and source (prevents double counting)
create unique index tourist_arrivals_unique_active
  on public.tourist_arrivals (report_date, destination_id, coalesce(data_source_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where archived_at is null;
create index tourist_arrivals_date_idx on public.tourist_arrivals (report_date) where archived_at is null;
create index tourist_arrivals_dest_idx on public.tourist_arrivals (destination_id);

-- B. Economic impact (per reporting period, optionally per destination)
create table public.economic_records (
  id                    uuid primary key default gen_random_uuid(),
  period_start          date not null,
  period_end            date not null,
  destination_id        uuid references public.destinations (id),
  data_source_id        uuid references public.data_sources (id),
  visitor_spending      numeric(16, 2) check (visitor_spending is null or visitor_spending >= 0),
  tourism_revenue       numeric(16, 2) check (tourism_revenue is null or tourism_revenue >= 0),
  jobs_direct           int check (jobs_direct is null or jobs_direct >= 0),
  jobs_indirect         int check (jobs_indirect is null or jobs_indirect >= 0),
  active_establishments int check (active_establishments is null or active_establishments >= 0),
  new_establishments    int check (new_establishments is null or new_establishments >= 0),
  -- documented = taken from official documents (permits, receipts, payroll)
  -- estimated  = computed or projected figure (e.g. arrivals x average spend)
  data_basis            text not null default 'estimated' check (data_basis in ('documented', 'estimated')),
  notes                 text check (notes is null or char_length(notes) <= 2000),
  verification_status   text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verification_note     text check (verification_note is null or char_length(verification_note) <= 500),
  verified_by           uuid references auth.users (id) on delete set null,
  verified_at           timestamptz,
  is_demo               boolean not null default false,
  created_by            uuid references auth.users (id) on delete set null,
  updated_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  archived_at           timestamptz,
  archived_by           uuid references auth.users (id) on delete set null,
  archive_reason        text check (archive_reason is null or char_length(archive_reason) <= 500),
  constraint economic_period_order check (period_end >= period_start),
  constraint economic_has_metric check (
    coalesce(visitor_spending, tourism_revenue, jobs_direct, jobs_indirect, active_establishments, new_establishments) is not null)
);
create index economic_records_period_idx on public.economic_records (period_start) where archived_at is null;

-- C. Social impact
create table public.social_records (
  id                     uuid primary key default gen_random_uuid(),
  report_date            date not null,
  destination_id         uuid references public.destinations (id),
  data_source_id         uuid references public.data_sources (id),
  satisfaction_rating    numeric(3, 2) check (satisfaction_rating is null or satisfaction_rating between 1 and 5),
  respondents            int check (respondents is null or respondents >= 0),
  feedback_summary       text check (feedback_summary is null or char_length(feedback_summary) <= 2000),
  community_participants int check (community_participants is null or community_participants >= 0),
  community_events       int check (community_events is null or community_events >= 0),
  cultural_activities    int check (cultural_activities is null or cultural_activities >= 0),
  observation            text check (observation is null or char_length(observation) <= 2000),
  notes                  text check (notes is null or char_length(notes) <= 2000),
  verification_status    text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verification_note      text check (verification_note is null or char_length(verification_note) <= 500),
  verified_by            uuid references auth.users (id) on delete set null,
  verified_at            timestamptz,
  is_demo                boolean not null default false,
  created_by             uuid references auth.users (id) on delete set null,
  updated_by             uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  archived_at            timestamptz,
  archived_by            uuid references auth.users (id) on delete set null,
  archive_reason         text check (archive_reason is null or char_length(archive_reason) <= 500),
  constraint social_rating_needs_respondents check (satisfaction_rating is null or coalesce(respondents, 0) > 0),
  constraint social_has_metric check (
    coalesce(satisfaction_rating, community_participants, community_events, cultural_activities) is not null
    or feedback_summary is not null or observation is not null)
);
create index social_records_date_idx on public.social_records (report_date) where archived_at is null;

-- D. Environmental impact
create table public.environmental_records (
  id                          uuid primary key default gen_random_uuid(),
  report_date                 date not null,
  destination_id              uuid references public.destinations (id),
  data_source_id              uuid references public.data_sources (id),
  water_m3                    numeric(14, 2) check (water_m3 is null or water_m3 >= 0),
  electricity_kwh             numeric(14, 2) check (electricity_kwh is null or electricity_kwh >= 0),
  waste_kg                    numeric(14, 2) check (waste_kg is null or waste_kg >= 0),
  waste_recycled_kg           numeric(14, 2) check (waste_recycled_kg is null or waste_recycled_kg >= 0),
  waste_collection_compliance numeric(5, 2) check (waste_collection_compliance is null or waste_collection_compliance between 0 and 100),
  water_quality               text check (water_quality is null or water_quality in ('good', 'fair', 'poor')),
  cleanliness_score           numeric(3, 2) check (cleanliness_score is null or cleanliness_score between 1 and 5),
  observation                 text check (observation is null or char_length(observation) <= 2000),
  notes                       text check (notes is null or char_length(notes) <= 2000),
  verification_status         text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verification_note           text check (verification_note is null or char_length(verification_note) <= 500),
  verified_by                 uuid references auth.users (id) on delete set null,
  verified_at                 timestamptz,
  is_demo                     boolean not null default false,
  created_by                  uuid references auth.users (id) on delete set null,
  updated_by                  uuid references auth.users (id) on delete set null,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  archived_at                 timestamptz,
  archived_by                 uuid references auth.users (id) on delete set null,
  archive_reason              text check (archive_reason is null or char_length(archive_reason) <= 500),
  constraint env_recycled_le_waste check (waste_recycled_kg is null or waste_kg is null or waste_recycled_kg <= waste_kg),
  constraint env_has_metric check (
    coalesce(water_m3, electricity_kwh, waste_kg, waste_recycled_kg, waste_collection_compliance, cleanliness_score) is not null
    or water_quality is not null or observation is not null)
);
create index environmental_records_date_idx on public.environmental_records (report_date) where archived_at is null;

-- E. Governance and compliance indicators
create table public.governance_indicators (
  id                  uuid primary key default gen_random_uuid(),
  period_start        date not null,
  period_end          date not null,
  indicator           text not null check (char_length(indicator) between 3 and 200),
  category            text not null check (category in ('reporting', 'verification', 'compliance', 'transparency', 'other')),
  destination_id      uuid references public.destinations (id),
  data_source_id      uuid references public.data_sources (id),
  target_value        numeric(14, 2) check (target_value is null or target_value >= 0),
  actual_value        numeric(14, 2) check (actual_value is null or actual_value >= 0),
  unit                text check (unit is null or char_length(unit) <= 40),
  compliance_status   text not null default 'not_assessed'
                      check (compliance_status in ('compliant', 'partially_compliant', 'non_compliant', 'not_assessed')),
  notes               text check (notes is null or char_length(notes) <= 2000),
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verification_note   text check (verification_note is null or char_length(verification_note) <= 500),
  verified_by         uuid references auth.users (id) on delete set null,
  verified_at         timestamptz,
  is_demo             boolean not null default false,
  created_by          uuid references auth.users (id) on delete set null,
  updated_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  archived_at         timestamptz,
  archived_by         uuid references auth.users (id) on delete set null,
  archive_reason      text check (archive_reason is null or char_length(archive_reason) <= 500),
  constraint governance_period_order check (period_end >= period_start)
);
create index governance_indicators_period_idx on public.governance_indicators (period_start) where archived_at is null;

-- ---------------------------------------------------------------------
-- Analytics outputs
-- ---------------------------------------------------------------------
create table public.analytics_summaries (
  id              uuid primary key default gen_random_uuid(),
  report_category text not null check (report_category in
                    ('arrivals', 'economic', 'social', 'environmental', 'governance', 'overall', 'ai')),
  period_start    date not null,
  period_end      date not null,
  granularity     text not null check (granularity in ('day', 'week', 'month', 'quarter', 'year')),
  metrics         jsonb not null default '{}'::jsonb,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (period_end >= period_start)
);
create index analytics_summaries_created_idx on public.analytics_summaries (created_at desc);

create table public.ai_insights (
  id            uuid primary key default gen_random_uuid(),
  period_start  date not null,
  period_end    date not null,
  model         text not null,
  -- exactly what was sent to the AI service (aggregated, non-identifiable)
  input_summary jsonb not null,
  -- structured AI output: analysis, insights, recommendations, summary, data gaps
  output        jsonb not null,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  check (period_end >= period_start)
);
create index ai_insights_created_idx on public.ai_insights (created_at desc);

create table public.forecasts (
  id                 uuid primary key default gen_random_uuid(),
  metric             text not null check (metric in
                       ('arrivals_total', 'arrivals_local', 'arrivals_foreign', 'tourism_revenue', 'visitor_spending', 'waste_kg')),
  method             text not null,
  horizon_months     int not null check (horizon_months between 1 and 24),
  history_months     int not null check (history_months >= 0),
  history_start      date,
  history_end        date,
  points             jsonb not null,
  accuracy           jsonb,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now()
);
create index forecasts_created_idx on public.forecasts (created_at desc);

-- ---------------------------------------------------------------------
-- CONNECT-DAET ingestion log
-- ---------------------------------------------------------------------
create table public.import_logs (
  id             uuid primary key default gen_random_uuid(),
  data_source_id uuid references public.data_sources (id),
  event_id       text check (event_id is null or char_length(event_id) <= 120),
  event_type     text check (event_type is null or char_length(event_type) <= 60),
  status         text not null check (status in ('processing', 'accepted', 'duplicate', 'rejected', 'error')),
  message        text check (message is null or char_length(message) <= 2000),
  record_table   text,
  record_id      uuid,
  payload        jsonb,
  remote_ip      text,
  received_at    timestamptz not null default now(),
  completed_at   timestamptz
);
-- Duplicate-event protection: one processing/accepted entry per source + event id
create unique index import_logs_event_unique
  on public.import_logs (data_source_id, event_id)
  where status in ('processing', 'accepted');
create index import_logs_received_idx on public.import_logs (received_at desc);
create index import_logs_status_idx on public.import_logs (status);

-- ---------------------------------------------------------------------
-- Immutable audit log
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,              -- intentionally no FK: history survives account removal
  actor_email text,
  actor_label text not null,     -- 'user' or 'system:<source>'
  action      text not null,
  entity      text not null,
  entity_id   text,
  details     jsonb not null default '{}'::jsonb
);
create index audit_logs_occurred_idx on public.audit_logs (occurred_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);
create index audit_logs_action_idx on public.audit_logs (action);
