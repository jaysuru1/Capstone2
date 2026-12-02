-- ======================================================================
-- TIA-DAS: ALL PENDING UPDATES IN ONE FILE
-- Copy EVERYTHING in this file (Ctrl+A, Ctrl+C), paste it into
-- Supabase > SQL Editor, then click Run. Safe to run more than once.
-- Contains: 4 performance, 5 delete accounts, 6 simplified roles.
-- ======================================================================


-- >>>>> migrations/20261203000004_performance.sql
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


-- >>>>> migrations/20261203000005_delete_accounts.sql
-- =====================================================================
-- TIA-DAS Migration 5 : super administrators can delete accounts that
-- are no longer active (status inactive or pending).
--
-- * Active accounts cannot be deleted: deactivate first.
-- * Nobody can delete their own account.
-- * Records the person created are KEPT; their created_by / updated_by /
--   verified_by / archived_by become empty (the audit log still shows
--   who did what, because audit_logs stores the email, not a link).
-- * The deletion itself is written to the immutable audit log.
-- Safe to run more than once.
-- =====================================================================

create or replace function public.guard_record()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  j      jsonb := to_jsonb(new);
  o      jsonb;
  v_meta text[] := array['verification_status', 'verification_note', 'verified_by', 'verified_at',
                         'updated_by', 'updated_at', 'archived_at', 'archived_by', 'archive_reason'];
  k      text;
  v_content_changed boolean := false;
begin
  -- Account deletion (public.delete_admin_account) clears created_by /
  -- updated_by / verified_by / archived_by on that person's records.
  -- Let that one maintenance update through unchanged and unaudited.
  if tg_op = 'UPDATE' and current_setting('tiadas.account_cleanup', true) = 'on' then
    return new;
  end if;
  -- Reporting dates may not be in the future (Asia/Manila calendar date)
  if (j ? 'report_date') and (j ->> 'report_date')::date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Reporting date cannot be in the future' using errcode = '23514';
  end if;
  if (j ? 'period_start') and (j ->> 'period_start')::date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Reporting period cannot start in the future' using errcode = '23514';
  end if;
  if (j ? 'period_end') and (j ->> 'period_end')::date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Reporting period cannot end in the future' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(v_uid, new.created_by);
    new.updated_by := v_uid;
    new.created_at := now();
    new.updated_at := now();
    new.archived_at := null;
    new.archived_by := null;
    new.archive_reason := null;
    if (j ? 'verification_status') then
      if v_uid is null or not public.can_verify_records() or new.verification_status = 'pending' then
        new.verification_status := 'pending';
        new.verified_by := null;
        new.verified_at := null;
      else
        new.verified_by := v_uid;
        new.verified_at := now();
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  o := to_jsonb(old);
  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.is_demo := old.is_demo;
  new.updated_at := now();
  new.updated_by := coalesce(v_uid, new.updated_by);

  -- archive / restore
  if new.archived_at is not null and old.archived_at is null then
    new.archived_at := now();
    new.archived_by := v_uid;
  elsif new.archived_at is null and old.archived_at is not null then
    new.archived_by := null;
    new.archive_reason := null;
  elsif new.archived_at is not null and old.archived_at is not null then
    -- archived records are read-only until restored
    raise exception 'Archived records cannot be edited. Restore the record first.' using errcode = '42501';
  end if;

  if (j ? 'verification_status') then
    for k in select jsonb_object_keys(j) loop
      if not (k = any (v_meta)) and (j -> k) is distinct from (o -> k) then
        v_content_changed := true;
      end if;
    end loop;

    if new.verification_status is distinct from old.verification_status then
      if v_uid is not null and not public.can_verify_records() then
        raise exception 'Only administrators can verify or reject records' using errcode = '42501';
      end if;
      if new.verification_status = 'pending' then
        new.verified_by := null;
        new.verified_at := null;
      else
        new.verified_by := v_uid;
        new.verified_at := now();
      end if;
    elsif v_content_changed and old.verification_status <> 'pending' then
      -- edited data must be reviewed again
      new.verification_status := 'pending';
      new.verified_by := null;
      new.verified_at := null;
      new.verification_note := 'Returned to pending review after edit';
    else
      new.verified_by := old.verified_by;
      new.verified_at := old.verified_at;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.audit_record_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb;
  k text;
  v_changes jsonb := '{}'::jsonb;
  v_action text;
  v_skip text[] := array['updated_at', 'updated_by', 'api_key_hash', 'last_ingest_at', 'last_login_at'];
begin
  -- Account deletion (public.delete_admin_account) clears created_by /
  -- updated_by / verified_by / archived_by on that person's records.
  -- Let that one maintenance update through unchanged and unaudited.
  if tg_op = 'UPDATE' and current_setting('tiadas.account_cleanup', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    v_action := 'create';
    perform public.write_audit(v_action, tg_table_name, n ->> 'id',
      jsonb_build_object('is_demo', coalesce((n ->> 'is_demo')::boolean, false),
                         'data_source_id', n ->> 'data_source_id'));
    return new;
  end if;

  o := to_jsonb(old);
  for k in select jsonb_object_keys(n) loop
    if not (k = any (v_skip)) and (n -> k) is distinct from (o -> k) then
      v_changes := v_changes || jsonb_build_object(k, jsonb_build_object('from', o -> k, 'to', n -> k));
    end if;
  end loop;

  if (n ->> 'api_key_hash') is distinct from (o ->> 'api_key_hash') then
    v_changes := v_changes || jsonb_build_object('api_key', case when n ->> 'api_key_hash' is null then 'revoked' else 'rotated' end);
  end if;

  if v_changes = '{}'::jsonb then
    return new; -- nothing meaningful changed
  end if;

  if (n ? 'archived_at') and (o ->> 'archived_at') is null and (n ->> 'archived_at') is not null then
    v_action := 'archive';
  elsif (n ? 'archived_at') and (o ->> 'archived_at') is not null and (n ->> 'archived_at') is null then
    v_action := 'restore';
  elsif (n ? 'verification_status') and (n ->> 'verification_status') is distinct from (o ->> 'verification_status')
        and (n ->> 'verification_status') in ('verified', 'rejected') then
    v_action := case when n ->> 'verification_status' = 'verified' then 'verify' else 'reject' end;
  elsif tg_table_name = 'admin_profiles' and (v_changes ? 'role_code' or v_changes ? 'status') then
    v_action := 'admin_access_change';
  else
    v_action := 'update';
  end if;

  perform public.write_audit(v_action, tg_table_name, n ->> 'id', jsonb_build_object('changes', v_changes));
  return new;
end;
$$;

create or replace function public.guard_data_source()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  -- Account deletion (public.delete_admin_account) clears created_by /
  -- updated_by / verified_by / archived_by on that person's records.
  -- Let that one maintenance update through unchanged and unaudited.
  if tg_op = 'UPDATE' and current_setting('tiadas.account_cleanup', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.code := old.code; -- the code identifies the source in import logs
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.delete_admin_account(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v public.admin_profiles%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Only a super administrator can delete administrator accounts' using errcode = '42501';
  end if;
  if p_id = auth.uid() then
    raise exception 'You cannot delete your own account' using errcode = '42501';
  end if;

  select * into v from public.admin_profiles where id = p_id;
  if not found then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  if v.status = 'active' then
    raise exception 'Only inactive or pending accounts can be deleted. Set the status to Inactive first.' using errcode = '42501';
  end if;

  perform public.write_audit('admin_account_deleted', 'admin_profiles', p_id::text,
    jsonb_build_object('email', v.email, 'full_name', v.full_name, 'position', v.position,
                       'role', v.role_code, 'status', v.status, 'last_login_at', v.last_login_at));

  perform set_config('tiadas.account_cleanup', 'on', true);
  delete from auth.users where id = p_id;   -- cascades to admin_profiles
  perform set_config('tiadas.account_cleanup', 'off', true);
end;
$$;

revoke all on function public.delete_admin_account(uuid) from public, anon;
grant execute on function public.delete_admin_account(uuid) to authenticated;


-- >>>>> migrations/20261203000006_simplified_roles.sql
-- =====================================================================
-- TIA-DAS Migration 6 : simplified roles
--
--   Tourism Administrator (code 'admin')
--       verifies / rejects records, manages administrator accounts,
--       data sources, destinations and settings. CANNOT add or edit records.
--   Data Encoder (code 'encoder')
--       the ONLY role that can add, edit, archive or restore records.
--   Viewer / Analyst (code 'viewer')
--       read only.
--
-- The Super Administrator role is removed: its account-management powers
-- move to the Tourism Administrator, and every super administrator
-- account becomes a Tourism Administrator.
-- Run AFTER migrations 4 and 5. Safe to run more than once.
-- =====================================================================

-- 1. Role definitions
update public.admin_roles
   set name = 'Tourism Administrator',
       description = 'Verifies or rejects tourism records and manages administrator accounts, data sources and settings. Cannot add or edit records.',
       can_write = false, can_verify = true, can_manage_admins = true, sort_order = 1
 where code = 'admin';
update public.admin_roles
   set description = 'The only role that adds, edits, archives and restores tourism records. Cannot verify records.',
       can_write = true, can_verify = false, can_manage_admins = false, sort_order = 2
 where code = 'encoder';
update public.admin_roles set sort_order = 3 where code = 'viewer';

-- 2. Move every Super Administrator to Tourism Administrator, then remove the role
update public.admin_profiles set role_code = 'admin' where role_code = 'super_admin';
delete from public.admin_roles where code = 'super_admin';

-- 3. Permission helpers
create or replace function public.can_write_records()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_admin_role() = 'encoder', false) $$;

create or replace function public.can_verify_records()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_admin_role() = 'admin', false) $$;

-- Name kept for compatibility: "can manage administrator accounts and settings"
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_admin_role() = 'admin', false) $$;

-- 4. Record update policies: encoders edit, administrators verify
do $$
declare t text;
begin
  foreach t in array array['tourist_arrivals', 'economic_records', 'social_records',
                           'environmental_records', 'governance_indicators'] loop
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated
                    using ((select public.can_write_records()) or (select public.can_verify_records()))
                    with check ((select public.can_write_records()) or (select public.can_verify_records()))', t);
  end loop;
end $$;

-- 5. Record guard: administrators may only change review fields.
--    Generated columns (e.g. total_count) are ignored: they are still empty
--    inside a BEFORE trigger and are not user edits.
create or replace function public.guard_record()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  j      jsonb := to_jsonb(new);
  o      jsonb;
  v_meta text[] := array['verification_status', 'verification_note', 'verified_by', 'verified_at',
                         'updated_by', 'updated_at', 'archived_at', 'archived_by', 'archive_reason'];
  k      text;
  v_content_changed boolean := false;
begin
  -- Account deletion (public.delete_admin_account) clears created_by /
  -- updated_by / verified_by / archived_by on that person's records.
  -- Let that one maintenance update through unchanged and unaudited.
  if tg_op = 'UPDATE' and current_setting('tiadas.account_cleanup', true) = 'on' then
    return new;
  end if;

  -- Tourism Administrators verify; only Data Encoders add or edit records.
  -- A non-encoder may change ONLY the review fields of a record.
  -- (Destinations are reference data managed by administrators.
  --  Archiving demonstration data from Settings stays allowed.)
  if tg_op = 'UPDATE' and v_uid is not null and tg_table_name <> 'destinations'
     and not public.can_write_records()
     and not coalesce((to_jsonb(old) ->> 'is_demo')::boolean, false) then
    for k in select jsonb_object_keys(j) loop
      if not (k = any (array['verification_status', 'verification_note', 'verified_by', 'verified_at',
                             'updated_by', 'updated_at']))
         and (j -> k) is distinct from (to_jsonb(old) -> k)
         and not exists (select 1 from pg_attribute a where a.attrelid = tg_relid and a.attname = k and a.attgenerated <> '') then
        raise exception 'Only Data Encoders can add, edit, archive or restore records. Tourism Administrators can only verify or reject them.'
          using errcode = '42501';
      end if;
    end loop;
  end if;
  -- Reporting dates may not be in the future (Asia/Manila calendar date)
  if (j ? 'report_date') and (j ->> 'report_date')::date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Reporting date cannot be in the future' using errcode = '23514';
  end if;
  if (j ? 'period_start') and (j ->> 'period_start')::date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Reporting period cannot start in the future' using errcode = '23514';
  end if;
  if (j ? 'period_end') and (j ->> 'period_end')::date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Reporting period cannot end in the future' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(v_uid, new.created_by);
    new.updated_by := v_uid;
    new.created_at := now();
    new.updated_at := now();
    new.archived_at := null;
    new.archived_by := null;
    new.archive_reason := null;
    if (j ? 'verification_status') then
      if v_uid is null or not public.can_verify_records() or new.verification_status = 'pending' then
        new.verification_status := 'pending';
        new.verified_by := null;
        new.verified_at := null;
      else
        new.verified_by := v_uid;
        new.verified_at := now();
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  o := to_jsonb(old);
  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.is_demo := old.is_demo;
  new.updated_at := now();
  new.updated_by := coalesce(v_uid, new.updated_by);

  -- archive / restore
  if new.archived_at is not null and old.archived_at is null then
    new.archived_at := now();
    new.archived_by := v_uid;
  elsif new.archived_at is null and old.archived_at is not null then
    new.archived_by := null;
    new.archive_reason := null;
  elsif new.archived_at is not null and old.archived_at is not null then
    -- archived records are read-only until restored
    raise exception 'Archived records cannot be edited. Restore the record first.' using errcode = '42501';
  end if;

  if (j ? 'verification_status') then
    for k in select jsonb_object_keys(j) loop
      if not (k = any (v_meta)) and (j -> k) is distinct from (o -> k)
         and not exists (select 1 from pg_attribute a where a.attrelid = tg_relid and a.attname = k and a.attgenerated <> '') then
        v_content_changed := true;
      end if;
    end loop;

    if new.verification_status is distinct from old.verification_status then
      if v_uid is not null and not public.can_verify_records() then
        raise exception 'Only administrators can verify or reject records' using errcode = '42501';
      end if;
      if new.verification_status = 'pending' then
        new.verified_by := null;
        new.verified_at := null;
      else
        new.verified_by := v_uid;
        new.verified_at := now();
      end if;
    elsif v_content_changed and old.verification_status <> 'pending' then
      -- edited data must be reviewed again
      new.verification_status := 'pending';
      new.verified_by := null;
      new.verified_at := null;
      new.verification_note := 'Returned to pending review after edit';
    else
      new.verified_by := old.verified_by;
      new.verified_at := old.verified_at;
    end if;
  end if;
  return new;
end;
$$;

-- 6. Clearer wording for account deletion
create or replace function public.delete_admin_account(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v public.admin_profiles%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Only a Tourism Administrator can delete accounts' using errcode = '42501';
  end if;
  if p_id = auth.uid() then
    raise exception 'You cannot delete your own account' using errcode = '42501';
  end if;
  select * into v from public.admin_profiles where id = p_id;
  if not found then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  if v.status = 'active' then
    raise exception 'Only inactive or pending accounts can be deleted. Set the status to Inactive first.' using errcode = '42501';
  end if;
  perform public.write_audit('admin_account_deleted', 'admin_profiles', p_id::text,
    jsonb_build_object('email', v.email, 'full_name', v.full_name, 'position', v.position,
                       'role', v.role_code, 'status', v.status, 'last_login_at', v.last_login_at));
  perform set_config('tiadas.account_cleanup', 'on', true);
  delete from auth.users where id = p_id;
  perform set_config('tiadas.account_cleanup', 'off', true);
end;
$$;
revoke all on function public.delete_admin_account(uuid) from public, anon;
grant execute on function public.delete_admin_account(uuid) to authenticated;

-- 7. Account-management wording in the profile guard
create or replace function public.guard_admin_profile()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  new.updated_at := now();
  if auth.uid() is null then
    return new; -- service role / migrations
  end if;
  if (new.role_code is distinct from old.role_code or new.status is distinct from old.status) then
    if not public.is_super_admin() then
      raise exception 'Only a Tourism Administrator can change roles or account status' using errcode = '42501';
    end if;
    if new.id = auth.uid() then
      raise exception 'You cannot change your own role or account status' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Check: should list Jerold Perillo (and any former super admin) as 'admin'
select full_name, email, role_code, status from public.admin_profiles order by role_code, full_name;

