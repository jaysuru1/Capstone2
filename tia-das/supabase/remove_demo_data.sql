-- =====================================================================
-- TIA-DAS : PERMANENTLY remove the demonstration (synthetic) data.
--
-- Run in Supabase › SQL Editor. Deletes only rows with is_demo = true
-- (created by seed_demo.sql). Records you entered yourself, destinations,
-- data sources, admin accounts and the audit log are NOT touched.
--
-- This cannot be undone. To get sample data back later, run
-- seed_demo.sql again.
-- =====================================================================

begin;

delete from public.tourist_arrivals      where is_demo;
delete from public.economic_records      where is_demo;
delete from public.social_records        where is_demo;
delete from public.environmental_records where is_demo;
delete from public.governance_indicators where is_demo;

-- Saved AI analyses / report snapshots that were built from demo data
delete from public.ai_insights
 where coalesce((input_summary -> 'context' ->> 'contains_demonstration_data')::boolean, false);

commit;

-- Refresh planner statistics
analyze public.tourist_arrivals;
analyze public.economic_records;
analyze public.social_records;
analyze public.environmental_records;
analyze public.governance_indicators;

-- Check: every count below should be 0
select 'tourist_arrivals' as table_name, count(*) as demo_rows from public.tourist_arrivals where is_demo
union all select 'economic_records', count(*) from public.economic_records where is_demo
union all select 'social_records', count(*) from public.social_records where is_demo
union all select 'environmental_records', count(*) from public.environmental_records where is_demo
union all select 'governance_indicators', count(*) from public.governance_indicators where is_demo;
