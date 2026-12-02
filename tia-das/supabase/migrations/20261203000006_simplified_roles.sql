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
