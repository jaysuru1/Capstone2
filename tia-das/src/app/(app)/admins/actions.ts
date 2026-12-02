"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { EMAIL_RE, passwordError } from "@/lib/validation";
import type { RoleCode } from "@/lib/roles";

export type AdminFormState = { error?: string; ok?: string };
const ROLES: RoleCode[] = ["super_admin", "admin", "encoder", "viewer"];
const UUID_RE = /^[0-9a-f-]{36}$/i;

/** Creates an auth account (service key, server-only) then sets role/status
 *  with the super admin's own session so the change is audited under them. */
export async function createAdminAccountAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const me = await checkAdmin(["super_admin"]);
  if (typeof me === "string") return { error: me };

  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const fullName = String(form.get("full_name") ?? "").trim();
  const position = String(form.get("position") ?? "").trim() || null;
  const role = String(form.get("role") ?? "") as RoleCode;
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");

  if (!EMAIL_RE.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  if (fullName.length < 2 || fullName.length > 120) return { error: "Full name must be 2–120 characters." };
  if (position && position.length > 120) return { error: "Position must be at most 120 characters." };
  if (!ROLES.includes(role)) return { error: "Choose a role." };
  const pwErr = passwordError(password);
  if (pwErr) return { error: pwErr };
  if (password !== confirm) return { error: "Passwords do not match." };

  let service;
  try {
    service = createAdminClient();
  } catch {
    return { error: "SUPABASE_SECRET_KEY is not configured on the server, so accounts cannot be created here. Create the user in the Supabase dashboard instead, then activate it below." };
  }
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) {
    return { error: /already|registered|exists/i.test(error?.message ?? "") ? "An account with this email already exists." : error?.message ?? "Could not create the account." };
  }

  const supabase = await createClient();
  const { error: upErr } = await supabase
    .from("admin_profiles")
    .update({ full_name: fullName, position, role_code: role, status: "active" })
    .eq("id", data.user.id);
  if (upErr) return { error: `Account created but activation failed: ${upErr.message}` };
  await logEvent(supabase, "admin_account_created", "admin_profiles", data.user.id, { email, role });
  revalidatePath("/admins");
  return { ok: `Administrator account for ${email} created and activated.` };
}

export async function updateAdminAccessAction(id: string, form: FormData) {
  if (!UUID_RE.test(id)) return;
  const me = await checkAdmin(["super_admin"]);
  if (typeof me === "string" || me.id === id) return;
  const role = String(form.get("role") ?? "") as RoleCode;
  const status = String(form.get("status") ?? "");
  if (!ROLES.includes(role) || !["active", "inactive", "pending"].includes(status)) return;
  const supabase = await createClient();
  await supabase.from("admin_profiles").update({ role_code: role, status }).eq("id", id);
  revalidatePath("/admins");
}

export async function resetPasswordAction(id: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  if (!UUID_RE.test(id)) return { error: "Invalid account." };
  const me = await checkAdmin(["super_admin"]);
  if (typeof me === "string") return { error: me };
  const password = String(form.get("password") ?? "");
  const pwErr = passwordError(password);
  if (pwErr) return { error: pwErr };
  let service;
  try {
    service = createAdminClient();
  } catch {
    return { error: "SUPABASE_SECRET_KEY is not configured on the server." };
  }
  const { error } = await service.auth.admin.updateUserById(id, { password });
  if (error) return { error: error.message };
  const supabase = await createClient();
  await logEvent(supabase, "password_changed", "admin_profiles", id, { by: "super_admin_reset" });
  return { ok: "Password reset. Share it with the user securely and ask them to change it after signing in." };
}

/** Permanently deletes an INACTIVE or PENDING administrator account.
 *  All checks are repeated in the database (public.delete_admin_account). */
export async function deleteAdminAccountAction(id: string, email: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  if (!UUID_RE.test(id)) return { error: "Invalid account." };
  const me = await checkAdmin(["super_admin"]);
  if (typeof me === "string") return { error: me };
  if (me.id === id) return { error: "You cannot delete your own account." };

  const typed = String(form.get("confirm") ?? "").trim().toLowerCase();
  if (typed !== email.toLowerCase()) return { error: "Type the account's email address exactly to confirm." };

  const supabase = await createClient();
  const { data: target } = await supabase.from("admin_profiles").select("status").eq("id", id).maybeSingle();
  if (!target) return { error: "Account not found. It may already have been deleted." };
  if (target.status === "active") return { error: "Set this account to Inactive first. Only inactive or pending accounts can be deleted." };

  const { error } = await supabase.rpc("delete_admin_account", { p_id: id });
  if (error) {
    return {
      error: /function .*delete_admin_account|could not find the function/i.test(error.message)
        ? "Account deletion is not set up in the database yet. Run migration 20261203000005_delete_accounts.sql in Supabase."
        : error.message,
    };
  }
  revalidatePath("/admins");
  return { ok: `The account ${email} was deleted. Their records and audit history are kept.` };
}
