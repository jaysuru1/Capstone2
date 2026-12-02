-- =====================================================================
-- TIA-DAS Migration 2 of 3 : authorization helpers, integrity triggers,
-- immutable audit logging and Row Level Security policies
-- =====================================================================

-- ---------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER so they can read
-- admin_profiles without recursive RLS checks)
-- ---------------------------------------------------------------------
create or replace function public.current_admin_role()
returns text
language sql stable security definer set search_path = public
as $$
  select role_code from public.admin_profiles
  where id = auth.uid() and status = 'active'
$$;

create or replace function public.is_active_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select public.current_admin_role() is not null $$;

create or replace function public.can_write_records()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_admin_role() in ('super_admin', 'admin', 'encoder'), false) $$;

create or replace function public.can_verify_records()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_admin_role() in ('super_admin', 'admin'), false) $$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_admin_role() = 'super_admin', false) $$;

-- ---------------------------------------------------------------------
-- Audit writer (internal). Only callable by other definer functions.
-- ---------------------------------------------------------------------
create or replace function public.write_audit(
  p_action text, p_entity text, p_entity_id text, p_details jsonb, p_label text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
begin
  if v_uid is not null then
    select email into v_email from public.admin_profiles where id = v_uid;
  end if;
  insert into public.audit_logs (actor_id, actor_email, actor_label, action, entity, entity_id, details)
  values (v_uid, v_email,
          coalesce(p_label, case when v_uid is null then 'system' else 'user' end),
          p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function public.write_audit(text, text, text, jsonb, text) from public, anon, authenticated;

-- Application events (login, logout, reports, AI runs ...). Callable by
-- signed-in administrators for a fixed list of actions only.
create or replace function public.log_event(
  p_action text, p_entity text default 'system', p_entity_id text default null, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.admin_profiles where id = auth.uid()) then
    raise exception 'No administrator profile' using errcode = '42501';
  end if;
  if p_action not in ('login', 'logout', 'login_denied', 'password_changed', 'report_generated',
                      'report_exported', 'ai_analysis_generated', 'ai_analysis_failed',
                      'forecast_saved', 'api_key_generated', 'api_key_revoked',
                      'admin_account_created', 'demo_data_archived') then
    raise exception 'Unsupported audit action %', p_action using errcode = '22023';
  end if;
  if p_action = 'login' then
    update public.admin_profiles set last_login_at = now() where id = auth.uid();
  end if;
  perform public.write_audit(p_action, coalesce(p_entity, 'system'), p_entity_id, p_details);
end;
$$;
revoke all on function public.log_event(text, text, text, jsonb) from public, anon;
grant execute on function public.log_event(text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Audit log immutability: no UPDATE, DELETE or TRUNCATE, ever.
-- ---------------------------------------------------------------------
create or replace function public.audit_logs_immutable()
returns trigger language plpgsql
as $$
begin
  raise exception 'Audit log entries are immutable and cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_immutable();

-- ---------------------------------------------------------------------
-- New auth user -> pending viewer profile. Role and status can only be
-- raised afterwards by a super administrator, so a public sign-up can
-- never grant itself access.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.admin_profiles (id, email, full_name, role_code, status)
  values (new.id, lower(new.email), left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), 'viewer', 'pending')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Protect privileged profile columns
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
      raise exception 'Only a super administrator can change roles or account status' using errcode = '42501';
    end if;
    if new.id = auth.uid() then
      raise exception 'You cannot change your own role or account status' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger admin_profiles_guard before update on public.admin_profiles
  for each row execute function public.guard_admin_profile();

-- ---------------------------------------------------------------------
-- Record integrity: ownership columns, review workflow, future dates
-- ---------------------------------------------------------------------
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

-- Generic audit trigger for data tables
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

do $$
declare t text;
begin
  foreach t in array array['tourist_arrivals', 'economic_records', 'social_records',
                           'environmental_records', 'governance_indicators', 'destinations'] loop
    execute format('create trigger %1$s_guard before insert or update on public.%1$s
                    for each row execute function public.guard_record()', t);
  end loop;
  foreach t in array array['tourist_arrivals', 'economic_records', 'social_records', 'environmental_records',
                           'governance_indicators', 'destinations', 'data_sources', 'admin_profiles'] loop
    execute format('create trigger %1$s_audit after insert or update on public.%1$s
                    for each row execute function public.audit_record_change()', t);
  end loop;
end $$;

-- data_sources ownership columns
create or replace function public.guard_data_source()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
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
create trigger data_sources_guard before insert or update on public.data_sources
  for each row execute function public.guard_data_source();

-- Output tables: stamp creator
create or replace function public.stamp_creator()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end;
$$;
create trigger analytics_summaries_stamp before insert on public.analytics_summaries
  for each row execute function public.stamp_creator();
create trigger ai_insights_stamp before insert on public.ai_insights
  for each row execute function public.stamp_creator();
create trigger forecasts_stamp before insert on public.forecasts
  for each row execute function public.stamp_creator();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.admin_roles           enable row level security;
alter table public.admin_profiles        enable row level security;
alter table public.destinations          enable row level security;
alter table public.data_sources          enable row level security;
alter table public.tourist_arrivals      enable row level security;
alter table public.economic_records      enable row level security;
alter table public.social_records        enable row level security;
alter table public.environmental_records enable row level security;
alter table public.governance_indicators enable row level security;
alter table public.analytics_summaries   enable row level security;
alter table public.ai_insights           enable row level security;
alter table public.forecasts             enable row level security;
alter table public.import_logs           enable row level security;
alter table public.audit_logs            enable row level security;

-- Anonymous visitors get nothing from this schema.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Roles: readable by signed-in users (needed to render role names)
create policy admin_roles_read on public.admin_roles
  for select to authenticated using (true);

-- Administrator profiles
create policy admin_profiles_read on public.admin_profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_active_admin());
create policy admin_profiles_update on public.admin_profiles
  for update to authenticated
  using (id = (select auth.uid()) or public.is_super_admin())
  with check (id = (select auth.uid()) or public.is_super_admin());
-- no insert policy (created by trigger) and no delete policy (deactivate instead)

-- Destinations and data sources: all admins read; super_admin/admin manage
create policy destinations_read on public.destinations
  for select to authenticated using (public.is_active_admin());
create policy destinations_insert on public.destinations
  for insert to authenticated with check (public.can_verify_records());
create policy destinations_update on public.destinations
  for update to authenticated using (public.can_verify_records()) with check (public.can_verify_records());

create policy data_sources_read on public.data_sources
  for select to authenticated using (public.is_active_admin());
create policy data_sources_insert on public.data_sources
  for insert to authenticated with check (public.can_verify_records());
create policy data_sources_update on public.data_sources
  for update to authenticated using (public.can_verify_records()) with check (public.can_verify_records());

-- Tourism records: all admins read; encoders and above write; no deletes
do $$
declare t text;
begin
  foreach t in array array['tourist_arrivals', 'economic_records', 'social_records',
                           'environmental_records', 'governance_indicators'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (public.is_active_admin())', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.can_write_records())', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated
                    using (public.can_write_records()) with check (public.can_write_records())', t);
  end loop;
end $$;

-- Analytics outputs: admins read, any active admin may create; immutable after
create policy analytics_summaries_read on public.analytics_summaries
  for select to authenticated using (public.is_active_admin());
create policy analytics_summaries_insert on public.analytics_summaries
  for insert to authenticated with check (public.is_active_admin());
create policy ai_insights_read on public.ai_insights
  for select to authenticated using (public.is_active_admin());
create policy ai_insights_insert on public.ai_insights
  for insert to authenticated with check (public.is_active_admin());
create policy forecasts_read on public.forecasts
  for select to authenticated using (public.is_active_admin());
create policy forecasts_insert on public.forecasts
  for insert to authenticated with check (public.is_active_admin());

-- Import logs are written only by the server ingestion endpoint (service role)
create policy import_logs_read on public.import_logs
  for select to authenticated using (public.is_active_admin());

-- Audit logs: readable by super_admin and admin; written only through definer functions
create policy audit_logs_read on public.audit_logs
  for select to authenticated using (public.can_verify_records());

-- Defense in depth: strip mutating privileges that no policy needs
revoke insert, update, delete, truncate on public.audit_logs from authenticated, anon;
revoke update, delete, truncate on public.import_logs from authenticated, anon;
revoke delete, truncate on public.tourist_arrivals, public.economic_records, public.social_records,
  public.environmental_records, public.governance_indicators, public.destinations, public.data_sources,
  public.admin_profiles, public.analytics_summaries, public.ai_insights, public.forecasts from authenticated;
revoke insert, update, delete, truncate on public.admin_roles from authenticated;
revoke update on public.analytics_summaries, public.ai_insights, public.forecasts from authenticated;

-- Helper functions are internal or read-only
revoke all on function public.guard_record() from public, anon, authenticated;
revoke all on function public.audit_record_change() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.guard_admin_profile() from public, anon, authenticated;
revoke all on function public.guard_data_source() from public, anon, authenticated;
revoke all on function public.stamp_creator() from public, anon, authenticated;
revoke all on function public.current_admin_role() from public, anon;
revoke all on function public.is_active_admin() from public, anon;
revoke all on function public.can_write_records() from public, anon;
revoke all on function public.can_verify_records() from public, anon;
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.current_admin_role(), public.is_active_admin(), public.can_write_records(),
  public.can_verify_records(), public.is_super_admin() to authenticated;
