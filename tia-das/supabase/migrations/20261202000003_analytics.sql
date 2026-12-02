-- =====================================================================
-- TIA-DAS Migration 3 of 3 : analytics aggregation functions
-- All functions are SECURITY INVOKER, so Row Level Security applies:
-- callers only aggregate rows they are allowed to read.
-- Archived and rejected records are excluded from every statistic.
-- =====================================================================

create or replace function public.assert_grain(p_grain text)
returns void language plpgsql immutable
as $$
begin
  if p_grain not in ('day', 'week', 'month', 'quarter', 'year') then
    raise exception 'Invalid granularity %', p_grain using errcode = '22023';
  end if;
end;
$$;

-- Tourist arrivals per time bucket
create or replace function public.fn_arrival_series(p_start date, p_end date, p_grain text)
returns table (
  bucket date, local_count bigint, foreign_count bigint, total_count bigint,
  verified_total bigint, record_count bigint, verified_records bigint, pending_records bigint, demo_records bigint)
language plpgsql stable security invoker set search_path = public
as $$
begin
  perform public.assert_grain(p_grain);
  return query
  select date_trunc(p_grain, a.report_date::timestamp)::date,
         sum(a.local_count)::bigint, sum(a.foreign_count)::bigint, sum(a.total_count)::bigint,
         coalesce(sum(a.total_count) filter (where a.verification_status = 'verified'), 0)::bigint,
         count(*)::bigint,
         count(*) filter (where a.verification_status = 'verified')::bigint,
         count(*) filter (where a.verification_status = 'pending')::bigint,
         count(*) filter (where a.is_demo)::bigint
  from public.tourist_arrivals a
  where a.archived_at is null and a.verification_status <> 'rejected'
    and a.report_date between p_start and p_end
  group by 1 order by 1;
end;
$$;

-- Economic indicators per bucket. Flows (spending, revenue, new
-- establishments) are summed; stocks (jobs, active establishments) are
-- averaged over the monthly totals inside the bucket to avoid double counting.
create or replace function public.fn_economic_series(p_start date, p_end date, p_grain text)
returns table (
  bucket date, visitor_spending numeric, tourism_revenue numeric, revenue_documented numeric,
  revenue_estimated numeric, revenue_verified numeric, jobs_direct numeric, jobs_indirect numeric,
  active_establishments numeric, new_establishments numeric, record_count bigint,
  verified_records bigint, documented_records bigint, demo_records bigint)
language plpgsql stable security invoker set search_path = public
as $$
begin
  perform public.assert_grain(p_grain);
  return query
  with monthly as (
    select date_trunc(p_grain, e.period_start::timestamp)::date as b,
           date_trunc('month', e.period_start::timestamp)::date as m,
           sum(e.visitor_spending) as vs,
           sum(e.tourism_revenue) as rev,
           sum(e.tourism_revenue) filter (where e.data_basis = 'documented') as rev_doc,
           sum(e.tourism_revenue) filter (where e.data_basis = 'estimated') as rev_est,
           sum(e.tourism_revenue) filter (where e.verification_status = 'verified') as rev_ver,
           sum(e.jobs_direct) as jd, sum(e.jobs_indirect) as ji,
           sum(e.active_establishments) as ae, sum(e.new_establishments) as ne,
           count(*) as n,
           count(*) filter (where e.verification_status = 'verified') as nv,
           count(*) filter (where e.data_basis = 'documented') as ndoc,
           count(*) filter (where e.is_demo) as nd
    from public.economic_records e
    where e.archived_at is null and e.verification_status <> 'rejected'
      and e.period_start between p_start and p_end
    group by 1, 2
  )
  select b, sum(vs), sum(rev), sum(rev_doc), sum(rev_est), sum(rev_ver),
         round(avg(jd)), round(avg(ji)), round(avg(ae)), sum(ne),
         sum(n)::bigint, sum(nv)::bigint, sum(ndoc)::bigint, sum(nd)::bigint
  from monthly group by b order by b;
end;
$$;

-- Social indicators per bucket (satisfaction weighted by respondents)
create or replace function public.fn_social_series(p_start date, p_end date, p_grain text)
returns table (
  bucket date, satisfaction numeric, respondents bigint, community_participants bigint,
  community_events bigint, cultural_activities bigint, feedback_entries bigint,
  record_count bigint, verified_records bigint, demo_records bigint)
language plpgsql stable security invoker set search_path = public
as $$
begin
  perform public.assert_grain(p_grain);
  return query
  select date_trunc(p_grain, s.report_date::timestamp)::date,
         round(sum(s.satisfaction_rating * s.respondents) filter (where s.satisfaction_rating is not null)
               / nullif(sum(s.respondents) filter (where s.satisfaction_rating is not null), 0), 2),
         coalesce(sum(s.respondents) filter (where s.satisfaction_rating is not null), 0)::bigint,
         sum(s.community_participants)::bigint, sum(s.community_events)::bigint,
         sum(s.cultural_activities)::bigint,
         count(*) filter (where s.feedback_summary is not null)::bigint,
         count(*)::bigint,
         count(*) filter (where s.verification_status = 'verified')::bigint,
         count(*) filter (where s.is_demo)::bigint
  from public.social_records s
  where s.archived_at is null and s.verification_status <> 'rejected'
    and s.report_date between p_start and p_end
  group by 1 order by 1;
end;
$$;

-- Environmental indicators per bucket
create or replace function public.fn_environment_series(p_start date, p_end date, p_grain text)
returns table (
  bucket date, water_m3 numeric, electricity_kwh numeric, waste_kg numeric, waste_recycled_kg numeric,
  collection_compliance numeric, cleanliness numeric, water_good bigint, water_fair bigint, water_poor bigint,
  record_count bigint, verified_records bigint, demo_records bigint)
language plpgsql stable security invoker set search_path = public
as $$
begin
  perform public.assert_grain(p_grain);
  return query
  select date_trunc(p_grain, v.report_date::timestamp)::date,
         sum(v.water_m3), sum(v.electricity_kwh), sum(v.waste_kg),
         sum(v.waste_recycled_kg) filter (where v.waste_kg is not null),
         round(avg(v.waste_collection_compliance), 2), round(avg(v.cleanliness_score), 2),
         count(*) filter (where v.water_quality = 'good')::bigint,
         count(*) filter (where v.water_quality = 'fair')::bigint,
         count(*) filter (where v.water_quality = 'poor')::bigint,
         count(*)::bigint,
         count(*) filter (where v.verification_status = 'verified')::bigint,
         count(*) filter (where v.is_demo)::bigint
  from public.environmental_records v
  where v.archived_at is null and v.verification_status <> 'rejected'
    and v.report_date between p_start and p_end
  group by 1 order by 1;
end;
$$;

-- Per-destination arrivals and visitor pressure
create or replace function public.fn_destination_summary(p_start date, p_end date)
returns table (
  destination_id uuid, destination_name text, category text, daily_capacity int,
  total_count bigint, local_count bigint, foreign_count bigint, days_reported bigint,
  avg_daily numeric, peak_daily bigint, pressure_ratio numeric)
language sql stable security invoker set search_path = public
as $$
  with daily as (
    select a.destination_id, a.report_date,
           sum(a.total_count) as t, sum(a.local_count) as l, sum(a.foreign_count) as f
    from public.tourist_arrivals a
    where a.archived_at is null and a.verification_status <> 'rejected'
      and a.report_date between p_start and p_end
    group by 1, 2
  )
  select d.id, d.name, d.category, d.daily_capacity,
         coalesce(sum(x.t), 0)::bigint, coalesce(sum(x.l), 0)::bigint, coalesce(sum(x.f), 0)::bigint,
         count(x.report_date)::bigint,
         round(avg(x.t), 1),
         max(x.t)::bigint,
         case when d.daily_capacity is null or count(x.report_date) = 0 then null
              else round(avg(x.t) / d.daily_capacity, 3) end
  from public.destinations d
  left join daily x on x.destination_id = d.id
  where d.archived_at is null
  group by d.id, d.name, d.category, d.daily_capacity
  order by 5 desc, d.name;
$$;

-- Review status counts per record table (governance)
create or replace function public.fn_governance_summary(p_start date, p_end date)
returns table (record_table text, verification_status text, record_count bigint, demo_records bigint)
language sql stable security invoker set search_path = public
as $$
  select 'tourist_arrivals', verification_status, count(*), count(*) filter (where is_demo)
    from public.tourist_arrivals where archived_at is null and report_date between p_start and p_end group by 2
  union all
  select 'economic_records', verification_status, count(*), count(*) filter (where is_demo)
    from public.economic_records where archived_at is null and period_start between p_start and p_end group by 2
  union all
  select 'social_records', verification_status, count(*), count(*) filter (where is_demo)
    from public.social_records where archived_at is null and report_date between p_start and p_end group by 2
  union all
  select 'environmental_records', verification_status, count(*), count(*) filter (where is_demo)
    from public.environmental_records where archived_at is null and report_date between p_start and p_end group by 2
  union all
  select 'governance_indicators', verification_status, count(*), count(*) filter (where is_demo)
    from public.governance_indicators where archived_at is null and period_start between p_start and p_end group by 2;
$$;

-- Governance indicator compliance counts
create or replace function public.fn_compliance_summary(p_start date, p_end date)
returns table (compliance_status text, record_count bigint)
language sql stable security invoker set search_path = public
as $$
  select compliance_status, count(*)
  from public.governance_indicators
  where archived_at is null and verification_status <> 'rejected'
    and period_start between p_start and p_end
  group by 1;
$$;

-- Ingestion status counts
create or replace function public.fn_import_summary(p_start date, p_end date)
returns table (status text, record_count bigint)
language sql stable security invoker set search_path = public
as $$
  select status, count(*)
  from public.import_logs
  where received_at >= p_start and received_at < (p_end + 1)
  group by 1;
$$;

-- Months with no arrival records (data completeness)
create or replace function public.fn_arrival_coverage(p_start date, p_end date)
returns table (month date, record_count bigint, destinations_reporting bigint)
language sql stable security invoker set search_path = public
as $$
  select m::date,
         count(a.id),
         count(distinct a.destination_id)
  from generate_series(date_trunc('month', p_start::timestamp), date_trunc('month', p_end::timestamp), interval '1 month') m
  left join public.tourist_arrivals a
    on a.archived_at is null and a.verification_status <> 'rejected'
   and date_trunc('month', a.report_date::timestamp) = m
   and a.report_date between p_start and p_end
  group by m order by m;
$$;

revoke all on function public.assert_grain(text) from public, anon;
revoke all on function public.fn_arrival_series(date, date, text) from public, anon;
revoke all on function public.fn_economic_series(date, date, text) from public, anon;
revoke all on function public.fn_social_series(date, date, text) from public, anon;
revoke all on function public.fn_environment_series(date, date, text) from public, anon;
revoke all on function public.fn_destination_summary(date, date) from public, anon;
revoke all on function public.fn_governance_summary(date, date) from public, anon;
revoke all on function public.fn_compliance_summary(date, date) from public, anon;
revoke all on function public.fn_import_summary(date, date) from public, anon;
revoke all on function public.fn_arrival_coverage(date, date) from public, anon;
grant execute on function public.assert_grain(text), public.fn_arrival_series(date, date, text),
  public.fn_economic_series(date, date, text), public.fn_social_series(date, date, text),
  public.fn_environment_series(date, date, text), public.fn_destination_summary(date, date),
  public.fn_governance_summary(date, date), public.fn_compliance_summary(date, date),
  public.fn_import_summary(date, date), public.fn_arrival_coverage(date, date)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Baseline reference data (real place names; no statistics)
-- ---------------------------------------------------------------------
insert into public.data_sources (code, name, source_type, subsystem_number, description) values
  ('mtcao_manual', 'MTCAO Manual Encoding', 'manual', null, 'Records encoded by Municipal Tourism, Culture and Arts Office personnel.'),
  ('tourist_information', 'CONNECT-DAET Tourist Information Subsystem', 'subsystem', null, 'Aggregated destination visit counts.'),
  ('events', 'CONNECT-DAET Events Subsystem', 'subsystem', null, 'Aggregated event attendance and community activities.'),
  ('booking', 'CONNECT-DAET Booking Subsystem', 'subsystem', null, 'Aggregated booking-based arrivals and spending estimates.'),
  ('ecommerce', 'CONNECT-DAET E-Commerce Subsystem', 'subsystem', null, 'Aggregated local product sales attributable to tourism.'),
  ('sentiment_analysis', 'CONNECT-DAET Sentiment Analysis Subsystem', 'subsystem', null, 'Aggregated visitor satisfaction and feedback themes.'),
  ('tourist_rewards', 'CONNECT-DAET Tourist Rewards Subsystem', 'subsystem', null, 'Aggregated confirmed destination visits from the rewards program.');

-- Destinations: real Daet places. Capacity is left blank until the MTCAO
-- sets an assessed carrying capacity (the demo seed fills sample values).
insert into public.destinations (name, slug, category, barangay, description) values
  ('Bagasbas Beach', 'bagasbas-beach', 'beach', 'Bagasbas',
   'Surfing and kiteboarding beach facing the Pacific Ocean; the main beach destination of Daet.'),
  ('Rizal Monument (Daet)', 'rizal-monument', 'heritage', null,
   'Recognized as the first monument erected in honor of Dr. Jose Rizal (1898).'),
  ('Daet Public Market', 'daet-public-market', 'market', null,
   'Central public market; local food, pasalubong and Camarines Norte pineapple products.'),
  ('Cathedral of Saint John the Baptist', 'st-john-cathedral', 'religious', null,
   'Seat of the Diocese of Daet.'),
  ('Camarines Norte Provincial Capitol Grounds', 'provincial-capitol', 'government', null,
   'Provincial capitol and park grounds used for civic and festival activities.');
