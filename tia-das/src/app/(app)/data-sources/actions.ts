"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { generateApiKey } from "@/lib/ingest";
import { containsPersonalIdentifier } from "@/lib/validation";

export type SourceState = { error?: string; ok?: string };
export type KeyState = { error?: string; key?: string };

const UUID_RE = /^[0-9a-f-]{36}$/i;
const TYPES = ["manual", "subsystem", "survey", "government_agency", "other"];

export async function createSourceAction(_prev: SourceState, form: FormData): Promise<SourceState> {
  const admin = await checkAdmin(["super_admin", "admin"]);
  if (typeof admin === "string") return { error: admin };
  const code = String(form.get("code") ?? "").trim().toLowerCase();
  const name = String(form.get("name") ?? "").trim();
  const source_type = String(form.get("source_type") ?? "");
  const subRaw = String(form.get("subsystem_number") ?? "").trim();
  const description = String(form.get("description") ?? "").trim() || null;

  if (!/^[a-z0-9_]{2,40}$/.test(code)) return { error: "Code must be 2–40 lowercase letters, numbers or underscores." };
  if (name.length < 2 || name.length > 150) return { error: "Name must be 2–150 characters." };
  if (!TYPES.includes(source_type)) return { error: "Choose a source type." };
  const subsystem_number = subRaw ? Number(subRaw) : null;
  if (subsystem_number !== null && (!Number.isInteger(subsystem_number) || subsystem_number < 1 || subsystem_number > 20))
    return { error: "Subsystem number must be a whole number from 1 to 20." };
  if (description && (description.length > 1000 || containsPersonalIdentifier(description)))
    return { error: "Description must be under 1000 characters and contain no personal contact details." };

  const supabase = await createClient();
  const { error } = await supabase.from("data_sources").insert({ code, name, source_type, subsystem_number, description });
  if (error) return { error: /duplicate/i.test(error.message) ? "That code is already used." : error.message };
  revalidatePath("/data-sources");
  return { ok: `Data source “${name}” created.` };
}

export async function toggleSourceAction(id: string, active: boolean) {
  if (!UUID_RE.test(id)) return;
  const admin = await checkAdmin(["super_admin", "admin"]);
  if (typeof admin === "string") return;
  const supabase = await createClient();
  await supabase.from("data_sources").update({ is_active: active }).eq("id", id);
  revalidatePath("/data-sources");
}

export async function generateKeyAction(id: string): Promise<KeyState> {
  if (!UUID_RE.test(id)) return { error: "Invalid source." };
  const admin = await checkAdmin(["super_admin", "admin"]);
  if (typeof admin === "string") return { error: admin };
  const { key, hash, prefix } = generateApiKey();
  const supabase = await createClient();
  const { error } = await supabase
    .from("data_sources")
    .update({ api_key_hash: hash, api_key_prefix: prefix, api_key_created_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };
  await logEvent(supabase, "api_key_generated", "data_sources", id, { prefix });
  revalidatePath("/data-sources");
  return { key };
}

export async function revokeKeyAction(id: string) {
  if (!UUID_RE.test(id)) return;
  const admin = await checkAdmin(["super_admin", "admin"]);
  if (typeof admin === "string") return;
  const supabase = await createClient();
  await supabase.from("data_sources").update({ api_key_hash: null, api_key_prefix: null, api_key_created_at: null }).eq("id", id);
  await logEvent(supabase, "api_key_revoked", "data_sources", id);
  revalidatePath("/data-sources");
}
