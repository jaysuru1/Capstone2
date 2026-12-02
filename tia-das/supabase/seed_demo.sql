-- =====================================================================
-- TIA-DAS  DEMONSTRATION DATA  (optional)
-- ---------------------------------------------------------------------
-- Every row inserted here has is_demo = true and is shown in the UI with
-- a "Demonstration data" label. These numbers are SYNTHETIC. They are
-- NOT official statistics of the Municipality of Daet and must not be
-- cited as such. Archive them from Settings > Demonstration data before
-- going live, or simply do not run this file in production.
--
-- Run AFTER the three migrations, in the Supabase SQL editor.
-- It covers the two previous calendar years up to yesterday.
-- =====================================================================

-- Run only once: stop with a clear message if demo data is already loaded.
do $$
begin
  if exists (select 1 from public.tourist_arrivals where is_demo and archived_at is null) then
    raise exception 'Demonstration data is already loaded. Nothing was changed. (To reload it, first archive the current demo data in Settings > Demonstration data.)';
  end if;
end $$;

select setseed(0.2026);

-- Sample carrying capacities (demonstration values only)
update public.destinations set daily_capacity = 3000 where slug = 'bagasbas-beach' and daily_capacity is null;
update public.destinations set daily_capacity = 800  where slug = 'rizal-monument' and daily_capacity is null;
update public.destinations set daily_capacity = 2500 where slug = 'daet-public-market' and daily_capacity is null;
update public.destinations set daily_capacity = 1200 where slug = 'st-john-cathedral' and daily_capacity is null;
update public.destinations set daily_capacity = 1500 where slug = 'provincial-capitol' and daily_capacity is null;

-- ---------------------------------------------------------------------
-- Daily tourist arrivals per destination
-- Seasonality: peaks in April-May (summer / Holy Week) and December;
-- weekends are busier; mild year-on-year growth.
-- ---------------------------------------------------------------------
with params as (
  select (date_trunc('year', current_date) - interval '2 years')::date as d0,
         (current_date - 1) as d1
), days as (
  select d::date as day from params, generate_series(params.d0, params.d1, interval '1 day') d
), dest as (
  select id, slug,
         case slug when 'bagasbas-beach' then 950 when 'daet-public-market' then 520
                   when 'rizal-monument' then 160 when 'st-john-cathedral' then 210 else 140 end as base,
         case slug when 'bagasbas-beach' then 0.07 when 'rizal-monument' then 0.05 else 0.02 end as foreign_share
  from public.destinations where archived_at is null
), gen as (
  select dest.id as destination_id, days.day,
         greatest(0, round(
           dest.base
           * (case extract(month from days.day)::int
                when 4 then 1.45 when 5 then 1.55 when 12 then 1.35 when 1 then 1.05
                when 3 then 1.15 when 6 then 1.10 when 7 then 0.85 when 8 then 0.80
                when 9 then 0.75 when 10 then 0.85 when 11 then 0.90 else 1.0 end)
           * (case when extract(isodow from days.day) in (6, 7) then 1.35 else 0.9 end)
           * (1 + 0.06 * (extract(year from days.day) - extract(year from (select d0 from params))))
           * (0.8 + random() * 0.4)))::int as total,
         dest.foreign_share
  from dest cross join days
)
insert into public.tourist_arrivals (report_date, destination_id, data_source_id, local_count, foreign_count, notes, is_demo)
select g.day, g.destination_id,
       (select id from public.data_sources where code = 'mtcao_manual'),
       g.total - round(g.total * g.foreign_share * (0.7 + random() * 0.6))::int,
       round(g.total * g.foreign_share * (0.7 + random() * 0.6))::int,
       'Demonstration data - synthetic', true
from gen g
where g.total - round(g.total * g.foreign_share * 1.3)::int >= 0;

-- ---------------------------------------------------------------------
-- Monthly municipality-wide economic records (estimated from arrivals)
-- ---------------------------------------------------------------------
with months as (
  select date_trunc('month', a.report_date)::date as m,
         sum(a.local_count) as l, sum(a.foreign_count) as f
  from public.tourist_arrivals a
  where a.is_demo and a.report_date < date_trunc('month', current_date)
  group by 1
)
insert into public.economic_records (period_start, period_end, data_source_id, visitor_spending, tourism_revenue,
  jobs_direct, jobs_indirect, active_establishments, new_establishments, data_basis, notes, is_demo)
select m, (m + interval '1 month - 1 day')::date,
       (select id from public.data_sources where code = 'mtcao_manual'),
       round(((l * 1450 + f * 4200) * (0.9 + random() * 0.2))::numeric, 2),
       round(((l * 1450 + f * 4200) * 0.62 * (0.9 + random() * 0.2))::numeric, 2),
       round(1150 + (l + f) / 160.0 * (0.9 + random() * 0.2)),
       round(680 + (l + f) / 300.0 * (0.9 + random() * 0.2)),
       round(410 + (extract(year from m) - extract(year from (select min(m) from months))) * 18 + random() * 6),
       round(2 + random() * 6),
       case when extract(month from m)::int in (3, 6, 9, 12) then 'documented' else 'estimated' end,
       'Demonstration data - synthetic estimate (arrivals x assumed average spend)', true
from months;

-- ---------------------------------------------------------------------
-- Monthly social impact records per destination
-- ---------------------------------------------------------------------
with months as (
  select generate_series(date_trunc('year', current_date) - interval '2 years',
                         date_trunc('month', current_date) - interval '1 month', interval '1 month')::date as m
)
insert into public.social_records (report_date, destination_id, data_source_id, satisfaction_rating, respondents,
  feedback_summary, community_participants, community_events, cultural_activities, observation, is_demo)
select (m + interval '1 month - 1 day')::date, d.id,
       (select id from public.data_sources where code = 'sentiment_analysis'),
       round(least(5, greatest(1, (case d.slug when 'bagasbas-beach' then 4.25 when 'daet-public-market' then 3.70 else 4.05 end)
             + (random() - 0.5) * 0.5
             - case when extract(month from m)::int in (4, 5) and d.slug = 'bagasbas-beach' then 0.35 else 0 end))::numeric, 2),
       round(25 + random() * 60)::int,
       case when d.slug = 'bagasbas-beach' and extract(month from m)::int in (4, 5)
              then 'Demo: visitors praised surfing conditions; complaints about crowding, parking and restroom availability.'
            when d.slug = 'daet-public-market'
              then 'Demo: visitors liked local pasalubong products; feedback on cleanliness and drainage near wet section.'
            else 'Demo: generally positive feedback on heritage information and friendliness of residents.' end,
       round(40 + random() * 160)::int,
       round(random() * 3)::int,
       round(random() * 4)::int,
       'Demonstration data - synthetic',
       true
from months cross join public.destinations d
where d.archived_at is null;

-- ---------------------------------------------------------------------
-- Monthly environmental records per destination
-- Waste rises with arrivals; recycling improves slowly over time.
-- ---------------------------------------------------------------------
with arr as (
  select destination_id, date_trunc('month', report_date)::date as m, sum(total_count) as visitors
  from public.tourist_arrivals
  where is_demo and report_date < date_trunc('month', current_date)
  group by 1, 2
), first_m as (select min(m) as m0 from arr)
insert into public.environmental_records (report_date, destination_id, data_source_id, water_m3, electricity_kwh,
  waste_kg, waste_recycled_kg, waste_collection_compliance, water_quality, cleanliness_score, observation, is_demo)
select (a.m + interval '1 month - 1 day')::date, a.destination_id,
       (select id from public.data_sources where code = 'mtcao_manual'),
       round((a.visitors * 0.045 * (0.85 + random() * 0.3))::numeric, 2),
       round((a.visitors * 0.32 * (0.85 + random() * 0.3))::numeric, 2),
       round((a.visitors * 0.38 * (0.85 + random() * 0.3))::numeric, 2),
       round((a.visitors * 0.38 * least(0.55, 0.18 + (extract(epoch from age(a.m, f.m0)) / 31557600.0) * 0.06)
              * (0.8 + random() * 0.2))::numeric, 2),
       round((72 + random() * 25)::numeric, 2),
       case when d.slug <> 'bagasbas-beach' then null
            when random() < 0.7 then 'good' when random() < 0.8 then 'fair' else 'poor' end,
       round(least(5, greatest(1, 3.4 + random() * 1.3
             - case when extract(month from a.m)::int in (4, 5) then 0.4 else 0 end))::numeric, 2),
       'Demonstration data - synthetic',
       true
from arr a cross join first_m f
join public.destinations d on d.id = a.destination_id;

-- ---------------------------------------------------------------------
-- Quarterly governance indicators
-- ---------------------------------------------------------------------
with q as (
  select generate_series(date_trunc('year', current_date) - interval '2 years',
                         date_trunc('quarter', current_date) - interval '3 months', interval '3 months')::date as qs
), ind as (
  select * from (values
    ('Monthly arrival reports submitted on time', 'reporting', 12::numeric, 'reports'),
    ('Accredited establishments inspected', 'compliance', 30::numeric, 'establishments'),
    ('Tourism records verified within 30 days', 'verification', 90::numeric, 'percent'),
    ('Tourism statistics published to the public', 'transparency', 1::numeric, 'publications')
  ) v(indicator, category, target, unit)
)
insert into public.governance_indicators (period_start, period_end, indicator, category, target_value, actual_value,
  unit, compliance_status, notes, is_demo)
select q.qs, (q.qs + interval '3 months - 1 day')::date, ind.indicator, ind.category, ind.target,
       x.actual, ind.unit,
       case when x.actual >= ind.target then 'compliant'
            when x.actual >= ind.target * 0.7 then 'partially_compliant' else 'non_compliant' end,
       'Demonstration data - synthetic', true
from q cross join ind
cross join lateral (select round(ind.target * (0.6 + random() * 0.5)) as actual) x;

-- ---------------------------------------------------------------------
-- Review status: older demo records verified, the most recent two
-- months left pending so the verification queue has work in it.
-- ---------------------------------------------------------------------
update public.tourist_arrivals set verification_status = 'verified'
  where is_demo and report_date < date_trunc('month', current_date) - interval '1 month';
update public.economic_records set verification_status = 'verified'
  where is_demo and period_start < date_trunc('month', current_date) - interval '2 months';
update public.social_records set verification_status = 'verified'
  where is_demo and report_date < date_trunc('month', current_date) - interval '1 month';
update public.environmental_records set verification_status = 'verified'
  where is_demo and report_date < date_trunc('month', current_date) - interval '1 month';
update public.governance_indicators set verification_status = 'verified'
  where is_demo and period_start < date_trunc('quarter', current_date) - interval '3 months';
