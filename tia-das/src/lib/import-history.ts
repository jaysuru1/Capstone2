import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCsvImportType, summarizeImport, type CsvOrigin } from "@/lib/csv-import";
import { EVENT_TABLE } from "@/lib/ingest";

/** One past CSV upload, rebuilt from its Import Logs rows. */
export type PastImport = {
  key: string;
  sourceId: string;
  at: string;
  fileName: string;
  uploadedBy: string;
  sourceName: string;
  typeKey: string;
  typeLabel: string;
  moduleKey?: string;
  table?: string;
  origin: CsvOrigin | null;
  rowsChecked: number;
  counts: { ready: number; imported: number; duplicate: number; error: number };
  summary: ReturnType<typeof summarizeImport>;
  /** Records from this upload still in use, and those removed with "Undo import" */
  active: number;
  undone: number;
  undoneAt: string | null;
  undoneNote: string | null;
};

/** archive_reason written by Undo import: "Import undone by <name>: <reason>" */
export const UNDO_PREFIX = "Import undone by ";

type LogRow = {
  data_source_id: string | null;
  event_type: string | null;
  status: string;
  message: string | null;
  payload: { event_id?: string; data?: Record<string, unknown>; csv?: { origin?: CsvOrigin } } | null;
  completed_at: string | null;
  record_table: string | null;
  record_id: string | null;
  source: { name: string } | null;
};

/**
 * Imports made before the journey was recorded: a Booking export can still be
 * recognized by its row ids, and its payment count read back from the notes.
 * Unknown numbers are NaN (shown as "—").
 */
function inferOrigin(accepted: LogRow[]): CsvOrigin | null {
  if (!accepted.some((r) => r.payload?.event_id?.startsWith("booking-"))) return null;
  const payments = accepted.reduce((s, r) => {
    const m = /payments: (\d+) completed(?:, (\d+) refunded)?/.exec(String(r.payload?.data?.notes ?? ""));
    return s + (m ? Number(m[1]) + Number(m[2] ?? 0) : 0);
  }, 0);
  return { kind: "booking_export", fileRows: NaN, personalRowsRemoved: NaN, summarizedFrom: payments || NaN, ignoredColumns: [] };
}

// Written by importRows: "CSV upload by <name> (<file>, row <n>): ..."
const MESSAGE_RE = /^CSV upload by (.+?) \((.+), row \d+\):/;

/**
 * The latest CSV uploads. All rows of one upload are logged together with the
 * same completion time, so source + time + file identify an upload.
 */
export async function getRecentImports(supabase: SupabaseClient, limit = 5): Promise<PastImport[]> {
  const { data, error } = await supabase
    .from("import_logs")
    .select("data_source_id, event_type, status, message, payload, completed_at, record_table, record_id, source:data_sources(name)")
    .like("message", "CSV upload by %")
    .order("completed_at", { ascending: false })
    .limit(3000);
  if (error || !data) return [];

  const groups = new Map<string, { rows: LogRow[]; by: string; file: string }>();
  for (const r of data as unknown as LogRow[]) {
    const m = MESSAGE_RE.exec(r.message ?? "");
    if (!m || !r.completed_at) continue;
    const key = `${r.data_source_id}|${r.completed_at}|${m[2]}`;
    if (!groups.has(key)) {
      if (groups.size >= limit) continue;
      groups.set(key, { rows: [], by: m[1], file: m[2] });
    }
    groups.get(key)!.rows.push(r);
  }

  // Which of the imported records are still active
  const state = new Map<string, { archived_at: string | null; archive_reason: string | null }>();
  const byTable = new Map<string, string[]>();
  for (const g of groups.values())
    for (const r of g.rows)
      if (r.status === "accepted" && r.record_table && r.record_id)
        byTable.set(r.record_table, [...(byTable.get(r.record_table) ?? []), r.record_id]);
  for (const [table, ids] of byTable) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data: recs } = await supabase.from(table).select("id, archived_at, archive_reason").in("id", ids.slice(i, i + 200));
      for (const rec of recs ?? []) state.set(rec.id, rec);
    }
  }

  return [...groups.entries()].map(([key, g]) => {
    const first = g.rows[0];
    const type = getCsvImportType(first.event_type);
    const accepted = g.rows.filter((r) => r.status === "accepted");
    const counts = {
      ready: 0,
      imported: accepted.length,
      duplicate: g.rows.filter((r) => r.status === "duplicate").length,
      error: g.rows.filter((r) => r.status === "rejected" || r.status === "error").length,
    };
    const recs = accepted.map((r) => (r.record_id ? state.get(r.record_id) : undefined)).filter((x) => !!x);
    const undoneRecs = recs.filter((x) => x.archived_at && x.archive_reason?.startsWith(UNDO_PREFIX));
    return {
      key,
      sourceId: first.data_source_id ?? "",
      active: recs.filter((x) => !x.archived_at).length,
      undone: undoneRecs.length,
      undoneAt: undoneRecs[0]?.archived_at ?? null,
      undoneNote: undoneRecs[0]?.archive_reason?.slice(UNDO_PREFIX.length) ?? null,
      at: first.completed_at!,
      fileName: g.file,
      uploadedBy: g.by,
      sourceName: first.source?.name ?? "Unknown source",
      typeKey: first.event_type ?? "",
      typeLabel: type?.label ?? first.event_type ?? "Data",
      moduleKey: type?.moduleKey,
      table: type ? EVENT_TABLE[type.key] : undefined,
      origin: accepted.find((r) => r.payload?.csv?.origin)?.payload?.csv?.origin ?? inferOrigin(accepted),
      rowsChecked: g.rows.length,
      counts,
      summary: summarizeImport(first.event_type ?? "", accepted.map((r) => r.payload?.data ?? {})),
    };
  });
}

/** The accepted rows (and their records) of one upload. */
export async function getImportRows(logs: SupabaseClient, sourceId: string, at: string, file: string) {
  const { data } = await logs
    .from("import_logs")
    .select("event_id, message, record_table, record_id")
    .eq("data_source_id", sourceId)
    .eq("completed_at", at)
    .eq("status", "accepted")
    .like("message", "CSV upload by %");
  return (data ?? []).filter((r) => MESSAGE_RE.exec(r.message ?? "")?.[2] === file && r.record_table && r.record_id) as
    { event_id: string | null; record_table: string; record_id: string }[];
}

/** Every Import Logs row of one upload (all statuses). */
export async function getImportLogIds(logs: SupabaseClient, sourceId: string, at: string, file: string) {
  const { data } = await logs
    .from("import_logs")
    .select("id, message")
    .eq("data_source_id", sourceId)
    .eq("completed_at", at)
    .like("message", "CSV upload by %");
  return (data ?? []).filter((r) => MESSAGE_RE.exec(r.message ?? "")?.[2] === file).map((r) => r.id as string | number);
}
