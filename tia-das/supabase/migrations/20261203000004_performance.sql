-- =====================================================================
-- TIA-DAS Migration 4 : Row Level Security performance
--
-- The original policies called public.is_active_admin() (and friends)
-- directly, so PostgreSQL re-evaluated the role lookup for EVERY row a
-- query touched. With thousands of records and ~18 analytics queries per
-- page, pages took a very long time to load.
--
-- Wrapping the call in (select ...) lets PostgreSQL evaluate it ONCE per
-- query (an "initPlan") and reuse the result. Security is unchanged:
-- the same functions decide the same access.
-- Safe to run more than once.
-- =====================================================================

-- Administrator profiles
drop policy if exists admin_profiles_read on public.admin_profiles;
create policy admin_profiles_read on public.admin_profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_active_admin()));

drop policy if exists admin_profiles_update on public.admin_profiles;
create policy admin_profiles_update on public.admin_profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select public.is_super_admin()))
  with check (id = (select auth.uid()) or (select public.is_super_admin()));

-- Destinations and data sources
drop policy if exists destinations_read on public.destinations;
create policy destinations_read on public.destinations
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists destinations_insert on public.destinations;
create policy destinations_insert on public.destinations
  for insert to authenticated with check ((select public.can_verify_records()));
drop policy if exists destinations_update on public.destinations;
create policy destinations_update on public.destinations
  for update to authenticated
  using ((select public.can_verify_records())) with check ((select public.can_verify_records()));

drop policy if exists data_sources_read on public.data_sources;
create policy data_sources_read on public.data_sources
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists data_sources_insert on public.data_sources;
create policy data_sources_insert on public.data_sources
  for insert to authenticated with check ((select public.can_verify_records()));
drop policy if exists data_sources_update on public.data_sources;
create policy data_sources_update on public.data_sources
  for update to authenticated
  using ((select public.can_verify_records())) with check ((select public.can_verify_records()));

-- Tourism record tables
do $$
declare t text;
begin
  foreach t in array array['tourist_arrivals', 'economic_records', 'social_records',
                           'environmental_records', 'governance_indicators'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('drop policy if exists %1$s_insert on public.%1$s', t);
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select to authenticated
                    using ((select public.is_active_admin()))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated
                    with check ((select public.can_write_records()))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated
                    using ((select public.can_write_records())) with check ((select public.can_write_records()))', t);
  end loop;
end $$;

-- Analytics outputs
drop policy if exists analytics_summaries_read on public.analytics_summaries;
create policy analytics_summaries_read on public.analytics_summaries
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists analytics_summaries_insert on public.analytics_summaries;
create policy analytics_summaries_insert on public.analytics_summaries
  for insert to authenticated with check ((select public.is_active_admin()));
drop policy if exists ai_insights_read on public.ai_insights;
create policy ai_insights_read on public.ai_insights
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists ai_insights_insert on public.ai_insights;
create policy ai_insights_insert on public.ai_insights
  for insert to authenticated with check ((select public.is_active_admin()));
drop policy if exists forecasts_read on public.forecasts;
create policy forecasts_read on public.forecasts
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists forecasts_insert on public.forecasts;
create policy forecasts_insert on public.forecasts
  for insert to authenticated with check ((select public.is_active_admin()));

-- Logs
drop policy if exists import_logs_read on public.import_logs;
create policy import_logs_read on public.import_logs
  for select to authenticated using ((select public.is_active_admin()));
drop policy if exists audit_logs_read on public.audit_logs;
create policy audit_logs_read on public.audit_logs
  for select to authenticated using ((select public.can_verify_records()));

-- Indexes for the destination summary and list pages
create index if not exists social_records_dest_idx on public.social_records (destination_id);
create index if not exists environmental_records_dest_idx on public.environmental_records (destination_id);
create index if not exists governance_indicators_status_idx on public.governance_indicators (verification_status);

-- Refresh planner statistics
analyze public.tourist_arrivals;
analyze public.economic_records;
analyze public.social_records;
analyze public.environmental_records;
analyze public.governance_indicators;
