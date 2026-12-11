"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkAdmin } from "@/lib/auth";
import { getModule } from "@/lib/modules/definitions";
import { friendlyDbError, validateModuleInput, type FieldErrors } from "@/lib/modules/validate";

export type FormState = { errors?: FieldErrors; message?: string; values?: Record<string, string> };

const echo = (form: FormData) =>
  Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

/** Tourism records cannot be added, edited or archived here (they come in through CSV import or the API); only destinations (setup data) can. */
const canChange = (moduleKey: string) => moduleKey === "destinations";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidateAll(moduleKey: string) {
  revalidatePath(`/data/${moduleKey}`);
  revalidatePath("/dashboard");
  revalidatePath("/governance");
  // Sidebar pending-review badges live in the shared layout
  revalidatePath("/", "layout");
}

/** Create (id = null) or update a record of any data module. */
export async function saveRecord(moduleKey: string, id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const mod = getModule(moduleKey);
  if (!mod) return { message: "Unknown module." };
  if (id && !UUID_RE.test(id)) return { message: "Invalid record." };
  if (!canChange(mod.key)) return { message: "Records are added through Import CSV or the subsystem API." };

  const admin = await checkAdmin(mod.writeRoles);
  if (typeof admin === "string") return { message: admin };

  const { values, errors } = validateModuleInput(mod, form);
  if (Object.keys(errors).length) {
    return { errors, message: errors._form ?? "Please correct the highlighted fields.", values: echo(form) };
  }

  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from(mod.table).update(values).eq("id", id).is("archived_at", null);
    if (error) return { message: friendlyDbError(error.message), values: echo(form) };
  } else {
    if (!values.data_source_id && mod.fields.some((f) => f.type === "source")) {
      // default to manual MTCAO encoding
      const { data: src } = await supabase.from("data_sources").select("id").eq("code", "mtcao_manual").maybeSingle();
      if (src) values.data_source_id = src.id;
    }
    const { error } = await supabase.from(mod.table).insert(values);
    if (error) return { message: friendlyDbError(error.message), values: echo(form) };
  }

  revalidateAll(mod.key);
  redirect(`/data/${mod.key}?saved=${id ? "updated" : "created"}`);
}

export async function archiveRecord(moduleKey: string, id: string, form: FormData) {
  const mod = getModule(moduleKey);
  if (!mod || !UUID_RE.test(id) || !canChange(mod.key)) return;
  const admin = await checkAdmin(mod.writeRoles);
  if (typeof admin === "string") redirect(`/data/${moduleKey}?error=${encodeURIComponent(admin)}`);

  const reason = String(form.get("reason") ?? "").trim().slice(0, 500);
  if (reason.length < 3) redirect(`/data/${moduleKey}?error=${encodeURIComponent("Give a reason for archiving (at least 3 characters).")}`);

  const supabase = await createClient();
  const { error } = await supabase
    .from(mod.table)
    .update({ archived_at: new Date().toISOString(), archive_reason: reason })
    .eq("id", id)
    .is("archived_at", null);
  revalidateAll(mod.key);
  redirect(`/data/${moduleKey}?${error ? "error=" + encodeURIComponent(friendlyDbError(error.message)) : "saved=archived"}`);
}

export async function restoreRecord(moduleKey: string, id: string) {
  const mod = getModule(moduleKey);
  if (!mod || !UUID_RE.test(id) || !canChange(mod.key)) return;
  const admin = await checkAdmin(mod.writeRoles);
  if (typeof admin === "string") redirect(`/data/${moduleKey}?error=${encodeURIComponent(admin)}`);

  const supabase = await createClient();
  const { error } = await supabase.from(mod.table).update({ archived_at: null }).eq("id", id);
  revalidateAll(mod.key);
  redirect(
    `/data/${moduleKey}?archived=1&${error ? "error=" + encodeURIComponent(friendlyDbError(error.message)) : "saved=restored"}`,
  );
}
