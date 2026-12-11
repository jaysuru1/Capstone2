"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { EVENT_TABLE } from "@/lib/ingest";
import { friendlyDbError } from "@/lib/modules/validate";
import { getImportLogIds, getImportRows, UNDO_PREFIX } from "@/lib/import-history";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLES = new Set<string>(Object.values(EVENT_TABLE));
const back = (q: string) => redirect(`/import-csv?${q}#recent-imports`);
const fail = (msg: string) => back(`undoError=${encodeURIComponent(msg)}`);

function refresh() {
  for (const p of ["/data/arrivals", "/data/economic", "/data/social", "/dashboard", "/governance", "/reports", "/import-csv", "/import-logs"])
    revalidatePath(p);
  revalidatePath("/", "layout");
}

/** Reads the form and loads the upload's records. Tourism Administrators only. */
async function load(form: FormData, allowEmpty = false) {
  const user = await checkAdmin(["admin"]);
  if (typeof user === "string") return fail(user === "You do not have permission to perform this action." ? "Only a Tourism Administrator can undo or restore an import." : user);
  const sourceId = String(form.get("sourceId") ?? "");
  const at = String(form.get("at") ?? "");
  const file = String(form.get("file") ?? "");
  if (!UUID_RE.test(sourceId) || Number.isNaN(Date.parse(at)) || !file) return fail("Unknown import.");
  let db;
  try {
    db = createAdminClient();
  } catch {
    return fail("This server is not configured for it (SUPABASE_SECRET_KEY is missing).");
  }
  const rows = (await getImportRows(db, sourceId, at, file)).filter((r) => TABLES.has(r.record_table));
  if (!rows.length && !allowEmpty) return fail("No records were found for this import.");
  return { user, db, rows, file, sourceId, at };
}

/**
 * Undo import: archives (hides) every record this upload created. Nothing is
 * deleted, so the import can be restored. The administrator's name and reason
 * are kept on each record and in the Audit Logs.
 */
export async function undoImport(form: FormData) {
  const reason = String(form.get("reason") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (reason.length < 3) return fail("Give a reason for undoing the import (at least 3 characters).");
  const { user, db, rows, file } = await load(form);
  const note = `${UNDO_PREFIX}${user.fullName}: ${reason}`.slice(0, 500);

  let count = 0;
  for (const table of new Set(rows.map((r) => r.record_table))) {
    const ids = rows.filter((r) => r.record_table === table).map((r) => r.record_id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db
        .from(table)
        .update({ archived_at: new Date().toISOString(), archive_reason: note })
        .in("id", ids.slice(i, i + 200))
        .is("archived_at", null)
        .select("id");
      if (error) return fail(friendlyDbError(error.message));
      count += data?.length ?? 0;
    }
  }
  refresh();
  return back(`undone=${count}&file=${encodeURIComponent(file)}`);
}

/** Restore import: brings back the records removed by Undo import. */
export async function restoreImport(form: FormData) {
  const { db, rows, file, sourceId } = await load(form);

  // The same rows imported again after the undo would be counted twice
  const mine = new Set(rows.map((r) => r.record_id));
  const eventIds = rows.map((r) => r.event_id).filter((x): x is string => !!x);
  for (let i = 0; i < eventIds.length; i += 200) {
    const { data: again } = await db
      .from("import_logs")
      .select("record_table, record_id")
      .eq("data_source_id", sourceId)
      .eq("status", "accepted")
      .in("event_id", eventIds.slice(i, i + 200));
    for (const a of again ?? []) {
      if (!a.record_id || mine.has(a.record_id) || !TABLES.has(a.record_table)) continue;
      const { data: rec } = await db.from(a.record_table).select("id").eq("id", a.record_id).is("archived_at", null).maybeSingle();
      if (rec) return fail("These rows were imported again after the undo. Undo that newer import first, then restore this one.");
    }
  }

  let count = 0;
  for (const table of new Set(rows.map((r) => r.record_table))) {
    const ids = rows.filter((r) => r.record_table === table).map((r) => r.record_id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db
        .from(table)
        .update({ archived_at: null })
        .in("id", ids.slice(i, i + 200))
        .like("archive_reason", `${UNDO_PREFIX}%`)
        .select("id");
      if (error) return fail(friendlyDbError(error.message));
      count += data?.length ?? 0;
    }
  }
  refresh();
  return back(`restored=${count}&file=${encodeURIComponent(file)}`);
}

/**
 * Delete permanently: removes the records this upload created AND its rows in
 * Import Logs, so the file is gone from the system and can be uploaded again
 * as new. This cannot be undone. One entry is written to the Audit Logs
 * (which can never be deleted) with who did it, the file, the count and the reason.
 */
export async function deleteImport(form: FormData) {
  const reason = String(form.get("reason") ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (String(form.get("confirm") ?? "").trim().toUpperCase() !== "DELETE") return fail("Type DELETE to confirm the permanent deletion.");
  if (reason.length < 3) return fail("Give a reason for deleting the import (at least 3 characters).");
  const { user, db, rows, file, sourceId, at } = await load(form, true);
  const logIds = await getImportLogIds(db, sourceId, at, file);
  if (!logIds.length) return fail("This import was not found. It may already be deleted.");

  // Audit first: if the trail cannot be written, nothing is deleted
  const { error: auditError } = await db.from("audit_logs").insert({
    actor_id: user.id,
    actor_email: user.email,
    actor_label: "user",
    action: "delete",
    entity: "csv_import",
    entity_id: file,
    details: {
      file, data_source_id: sourceId, imported_at: at, reason,
      records_deleted: rows.length, tables: [...new Set(rows.map((r) => r.record_table))], log_rows_deleted: logIds.length,
    },
  });
  if (auditError) return fail("Could not write the audit entry, so nothing was deleted.");

  let count = 0;
  for (const table of new Set(rows.map((r) => r.record_table))) {
    const ids = rows.filter((r) => r.record_table === table).map((r) => r.record_id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from(table).delete().in("id", ids.slice(i, i + 200)).select("id");
      if (error) return fail(friendlyDbError(error.message));
      count += data?.length ?? 0;
    }
  }
  for (let i = 0; i < logIds.length; i += 200) {
    const { error } = await db.from("import_logs").delete().in("id", logIds.slice(i, i + 200));
    if (error) return fail(friendlyDbError(error.message));
  }
  refresh();
  revalidatePath("/audit-logs");
  return back(`deleted=${count}&file=${encodeURIComponent(file)}`);
}
