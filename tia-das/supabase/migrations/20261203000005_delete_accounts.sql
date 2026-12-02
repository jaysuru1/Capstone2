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
