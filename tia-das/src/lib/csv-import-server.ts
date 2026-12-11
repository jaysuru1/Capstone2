import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCsv } from "@/lib/csv";
import { CSV_MAX_CHARS, CSV_MAX_ROWS, type CsvColumn, type CsvImportType } from "@/lib/csv-import";
import { EVENT_SCHEMAS, EVENT_TABLE, zodMessage } from "@/lib/ingest";
import { friendlyDbError } from "@/lib/modules/validate";

export type CsvRowStatus = "ready" | "imported" | "duplicate" | "error";

export type CsvRow = {
  /** Spreadsheet row number (the header is row 1) */
  row: number;
  status: CsvRowStatus;
  message?: string;
  eventId: string;
  /** Cells as written in the file, keyed by column name (for display) */
  cells: Record<string, string>;
  /** Validated event data (status "ready") */
  data?: Record<string, unknown>;
  destinationId?: string | null;
};

export type CsvSource = { id: string; name: string; code: string };

const EVENT_ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;

const normHeader = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, "_");

function toIsoDate(v: string): string {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  const slash = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(v);
  if (slash) return `${slash[1]}-${slash[2].padStart(2, "0")}-${slash[3].padStart(2, "0")}`;
  return v; // the schema reports the expected format
}

function convert(col: CsvColumn, v: string): { value?: unknown; error?: string } {
  switch (col.type) {
    case "int":
    case "number": {
      const n = Number(v.replace(/^(php|₱)/i, "").replace(/[,\s₱]/g, ""));
      if (!Number.isFinite(n)) return { error: `${col.name}: "${v.slice(0, 30)}" is not a number` };
      if (col.type === "int" && !Number.isInteger(n)) return { error: `${col.name}: must be a whole number` };
      return { value: n };
    }
    case "date":
      return { value: toIsoDate(v) };
    case "enum": {
      const s = v.toLowerCase();
      if (col.options && !col.options.includes(s)) return { error: `${col.name}: use ${col.options.join(", ")}` };
      return { value: s };
    }
    case "destination":
      return { value: v.toLowerCase() };
    default:
      return { value: v };
  }
}

function stableId(type: string, data: Record<string, unknown>): string {
  const sorted = Object.keys(data).sort().map((k) => [k, data[k]]);
  return "csv-" + createHash("sha256").update(type + JSON.stringify(sorted), "utf8").digest("hex").slice(0, 40);
}

/** Step 1: read the file and validate every row on its own (no database). */
export function parseCsvRows(type: CsvImportType, csvText: string): { error?: string; rows: CsvRow[] } {
  if (!csvText.trim()) return { error: "The file is empty.", rows: [] };
  if (csvText.length > CSV_MAX_CHARS) return { error: "The file is too large. Split it into smaller files (up to 1,000 rows each).", rows: [] };

  const table = parseCsv(csvText);
  if (table.length < 2) return { error: "The file has no data rows under the header row.", rows: [] };

  const headers = table[0].map(normHeader);
  const known = new Map(type.columns.map((c) => [c.name, c]));
  const unknown = headers.filter((h) => h && !known.has(h));
  if (unknown.length) {
    return {
      error: `Unknown column(s): ${unknown.join(", ")}. For ${type.label}, use exactly the columns in the template.`,
      rows: [],
    };
  }
  const repeated = headers.filter((h, i) => h && headers.indexOf(h) !== i);
  if (repeated.length) return { error: `Column(s) appear more than once: ${[...new Set(repeated)].join(", ")}.`, rows: [] };
  const missing = type.columns.filter((c) => c.required && !headers.includes(c.name)).map((c) => c.name);
  if (missing.length) return { error: `Missing required column(s): ${missing.join(", ")}.`, rows: [] };

  const body = table.slice(1);
  if (body.length > CSV_MAX_ROWS) return { error: `The file has ${body.length} rows. The limit is ${CSV_MAX_ROWS} rows per file.`, rows: [] };

  const seen = new Map<string, number>();
  return {
    rows: body.map((cellsArr, i): CsvRow => {
      const row = i + 2;
      const cells: Record<string, string> = {};
      headers.forEach((h, j) => h && (cells[h] = cellsArr[j] ?? ""));
      const errors: string[] = [];
      if (cellsArr.length > headers.length && cellsArr.slice(headers.length).some((c) => c !== "")) {
        errors.push("the row has more cells than there are columns");
      }

      const raw: Record<string, unknown> = {};
      let givenId = "";
      for (const h of headers) {
        const v = cells[h];
        if (!h || !v) continue;
        if (h === "event_id") {
          givenId = v;
          continue;
        }
        const r = convert(known.get(h)!, v);
        if (r.error) errors.push(r.error);
        else raw[h] = r.value;
      }
      for (const c of type.columns) {
        if (c.required && !cells[c.name]) errors.push(`${c.name} is required`);
      }
      if (givenId && !EVENT_ID_RE.test(givenId)) errors.push("event_id: use 1–120 letters, digits, . _ : -");
      if (errors.length) return { row, status: "error", message: errors.join("; "), eventId: givenId, cells };

      const parsed = EVENT_SCHEMAS[type.key].safeParse(raw);
      if (!parsed.success) return { row, status: "error", message: zodMessage(parsed.error), eventId: givenId, cells };
      const data = parsed.data as Record<string, unknown>;

      const eventId = givenId || stableId(type.key, data);
      const first = seen.get(eventId);
      if (first) {
        return { row, status: "duplicate", message: `Same as row ${first} in this file; skipped.`, eventId, cells };
      }
      seen.set(eventId, row);
      return { row, status: "ready", eventId, cells, data };
    }),
  };
}

/** Step 2: checks that need the database (destination codes, earlier imports, existing records). */
export async function checkRowsAgainstDb(
  type: CsvImportType,
  rows: CsvRow[],
  source: CsvSource,
  db: SupabaseClient,
  logs: SupabaseClient,
): Promise<void> {
  const ready = () => rows.filter((r) => r.status === "ready");

  // Destination codes -> ids
  const slugs = [...new Set(ready().map((r) => r.data!.destination as string | undefined).filter(Boolean))] as string[];
  const destIds = new Map<string, string>();
  if (slugs.length) {
    const { data } = await db.from("destinations").select("id, slug").in("slug", slugs).is("archived_at", null);
    for (const d of data ?? []) destIds.set(d.slug, d.id);
  }
  for (const r of ready()) {
    const slug = r.data!.destination as string | undefined;
    if (!slug) {
      r.destinationId = null;
    } else if (destIds.has(slug)) {
      r.destinationId = destIds.get(slug)!;
    } else {
      r.status = "error";
      r.message = `Unknown destination code '${slug}'. See the destination codes listed on this page.`;
    }
  }

  // Already imported from this source (same event id)
  const ids = ready().map((r) => r.eventId);
  const done = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await logs
      .from("import_logs")
      .select("event_id")
      .eq("data_source_id", source.id)
      .eq("status", "accepted")
      .in("event_id", ids.slice(i, i + 200));
    for (const l of data ?? []) done.add(l.event_id);
  }
  for (const r of ready()) {
    if (done.has(r.eventId)) {
      r.status = "duplicate";
      r.message = "Already imported from this source earlier; skipped.";
    }
  }

  // Tourist arrivals: one active record per date + destination + source
  if (type.key === "tourist_arrivals") {
    const key = (d: string, dest: string | null | undefined) => `${d}|${dest}`;
    const existing = new Set<string>();
    const dates = [...new Set(ready().map((r) => r.data!.report_date as string))];
    for (let i = 0; i < dates.length; i += 100) {
      const { data } = await db
        .from("tourist_arrivals")
        .select("report_date, destination_id")
        .eq("data_source_id", source.id)
        .is("archived_at", null)
        .in("report_date", dates.slice(i, i + 100));
      for (const a of data ?? []) existing.add(key(a.report_date, a.destination_id));
    }
    const inFile = new Map<string, number>();
    for (const r of ready()) {
      const k = key(r.data!.report_date as string, r.destinationId);
      if (existing.has(k)) {
        r.status = "error";
        r.message = "A record for this date and destination from this source already exists. Edit it in Tourist Arrivals instead.";
      } else if (inFile.has(k)) {
        r.status = "error";
        r.message = `Row ${inFile.get(k)} already has this date and destination.`;
      } else inFile.set(k, r.row);
    }
  }
}

/** Step 3: store the ready rows as PENDING records and log every row in Import Logs. */
export async function importRows(
  type: CsvImportType,
  rows: CsvRow[],
  source: CsvSource,
  fileName: string,
  importedBy: string,
  db: SupabaseClient,
  logs: SupabaseClient,
): Promise<void> {
  const by = importedBy.replace(/[^\p{L}\p{N} .,'-]/gu, "").slice(0, 80) || "unknown user";
  const table = EVENT_TABLE[type.key];
  const file = fileName.replace(/[^\w .()-]/g, "").slice(0, 80) || "upload.csv";

  const toRecord = (r: CsvRow) => {
    const { destination: _omit, ...fields } = r.data!;
    void _omit;
    const tag = `Imported from ${source.name} via CSV upload by ${by} (${file}, row ${r.row})`;
    const notes =
      (type.key === "tourist_arrivals" || type.key === "economic_activity") && fields.notes ? `${fields.notes} — ${tag}` : tag;
    return { ...fields, notes, destination_id: r.destinationId ?? null, data_source_id: source.id };
  };

  const recordIds = new Map<number, string>();
  const ready = rows.filter((r) => r.status === "ready");
  for (let i = 0; i < ready.length; i += 100) {
    const chunk = ready.slice(i, i + 100);
    const { data, error } = await db.from(table).insert(chunk.map(toRecord)).select("id");
    if (!error && data && data.length === chunk.length) {
      chunk.forEach((r, j) => recordIds.set(r.row, data[j].id));
      continue;
    }
    // One bad row fails the whole batch: insert this batch row by row instead.
    for (const r of chunk) {
      const { data: one, error: oneErr } = await db.from(table).insert(toRecord(r)).select("id").single();
      if (oneErr || !one) {
        r.status = "error";
        r.message = friendlyDbError(oneErr?.message ?? "Could not save the row.");
      } else recordIds.set(r.row, one.id);
    }
  }

  const now = new Date().toISOString();
  const logRows = rows.map((r) => {
    const id = recordIds.get(r.row);
    if (id) r.status = "imported";
    return {
      data_source_id: source.id,
      event_id: r.eventId ? r.eventId.slice(0, 120) : null,
      event_type: type.key,
      status: id ? "accepted" : r.status === "duplicate" ? "duplicate" : "rejected",
      message: `CSV upload by ${by} (${file}, row ${r.row}): ${id ? "Stored as pending record" : r.message ?? "Not imported"}`.slice(0, 2000),
      record_table: id ? table : null,
      record_id: id ?? null,
      // Payload is kept only for accepted rows (rejected rows may hold disallowed data)
      payload: id ? { event_id: r.eventId, event_type: type.key, data: r.data, csv: { file, row: r.row } } : null,
      completed_at: now,
    };
  });
  for (let i = 0; i < logRows.length; i += 200) {
    const chunk = logRows.slice(i, i + 200);
    const { error } = await logs.from("import_logs").insert(chunk);
    if (error) for (const l of chunk) await logs.from("import_logs").insert(l);
  }
  if (recordIds.size) await logs.from("data_sources").update({ last_ingest_at: now }).eq("id", source.id);
}
