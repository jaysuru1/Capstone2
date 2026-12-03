"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { passwordError } from "@/lib/validation";

export type SettingsState = { error?: string; ok?: string };

export async function updateProfileAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await checkAdmin();
  if (typeof me === "string") return { error: me };
  const full_name = String(form.get("full_name") ?? "").trim();
  const position = String(form.get("position") ?? "").trim() || null;
  if (full_name.length < 2 || full_name.length > 120) return { error: "Full name must be 2–120 characters." };
  if (position && position.length > 120) return { error: "Position must be at most 120 characters." };
  const supabase = await createClient();
  const { error } = await supabase.from("admin_profiles").update({ full_name, position }).eq("id", me.id);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: "Profile updated." };
}

export async function changePasswordAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await checkAdmin();
  if (typeof me === "string") return { error: me };
  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (!current) return { error: "Enter your current password." };
  const pwErr = passwordError(next);
  if (pwErr) return { error: pwErr };
  if (next !== confirm) return { error: "New passwords do not match." };
  if (next === current) return { error: "The new password must be different from the current one." };

  const supabase = await createClient();
  const { error: reauth } = await supabase.auth.signInWithPassword({ email: me.email, password: current });
  if (reauth) return { error: "Current password is incorrect." };
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) return { error: error.message };
  await logEvent(supabase, "password_changed", "admin_profiles", me.id, { by: "self" });
  return { ok: "Password changed." };
}

const DEMO_TABLES = ["tourist_arrivals", "economic_records", "social_records", "environmental_records", "governance_indicators"];

export async function archiveDemoDataAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await checkAdmin(["admin"]);
  if (typeof me === "string") return { error: me };
  if (String(form.get("confirm") ?? "") !== "ARCHIVE DEMO DATA") return { error: "Type ARCHIVE DEMO DATA to confirm." };
  const supabase = await createClient();
  const counts: Record<string, number> = {};
  for (const t of DEMO_TABLES) {
    const { count, error } = await supabase
      .from(t)
      .update({ archived_at: new Date().toISOString(), archive_reason: "Demonstration data archived before official use" }, { count: "exact" })
      .eq("is_demo", true)
      .is("archived_at", null);
    if (error) return { error: `${t}: ${error.message}` };
    counts[t] = count ?? 0;
  }
  await logEvent(supabase, "demo_data_archived", "system", null, counts);
  revalidatePath("/", "layout");
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { ok: `${total.toLocaleString()} demonstration records archived. They remain in the database for audit but are excluded from all analytics.` };
}

export async function restoreDemoDataAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const me = await checkAdmin(["admin"]);
  if (typeof me === "string") return { error: me };
  if (String(form.get("confirm") ?? "") !== "RESTORE DEMO DATA") return { error: "Type RESTORE DEMO DATA to confirm." };
  const supabase = await createClient();
  let total = 0;
  for (const t of DEMO_TABLES) {
    // Each restored record is written to the audit log by the database trigger.
    const { count, error } = await supabase
      .from(t)
      .update({ archived_at: null, archive_reason: null }, { count: "exact" })
      .eq("is_demo", true)
      .not("archived_at", "is", null);
    if (error) return { error: `${t}: ${error.message}` };
    total += count ?? 0;
  }
  revalidatePath("/", "layout");
  return { ok: `${total.toLocaleString()} demonstration records restored. They are included in analytics again.` };
}
