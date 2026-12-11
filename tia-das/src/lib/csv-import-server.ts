import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCsv } from "@/lib/csv";
import { CSV_MAX_CHARS, CSV_MAX_ROWS, findHeaderRow, type CsvOrigin, isBookingExport, normHeader, resolveColumn, type CsvColumn, type CsvImportType } from "@/lib/csv-import";
import { EVENT_SCHEMAS, EVENT_TABLE, zodMessage } from "@/lib/ingest";
import { friendlyDbError } from "@/lib/modules/validate";
import { containsPersonalIdentifier } from "@/lib/validation";
import { addDays, addMonths, todayManila, truncate } from "@/lib/period";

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
  /** Notes column for data types whose API event has no notes field */
  extraNotes?: string;
};

export type CsvSource = { id: string; name: string; code: string };

const EVENT_ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;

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

/** Columns written by TIA-DAS's own Export CSV that are system data, not input. */
const EXPORT_ONLY = new Set([
  "id", "data_source", "verification_status", "verification_note", "verified_at", "verified_by", "is_demo",
  "created_at", "updated_at", "created_by", "updated_by", "total_count", "archived_at", "archive_reason",
]);

export type DestinationRef = { slug: string; name: string };

/** Manila calendar date (YYYY-MM-DD) of a timestamp such as "2026-10-20 06:54:02.42+00". */
function manilaDate(ts: string): string | null {
  const iso = ts.trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return /^\d{4}-\d{2}-\d{2}/.test(ts) ? ts.slice(0, 10) : null;
  return new Date(t + 8 * 3600_000).toISOString().slice(0, 10);
}

/** Destination whose name (or code) appears in a tour title, longest match first. */
function destinationForTitle(title: string, destinations: DestinationRef[]): string | null {
  const t = title.toLowerCase();
  let best: { slug: string; len: number } | null = null;
  for (const d of destinations) {
    const keys = [d.name.replace(/\(.*?\)/g, "").trim().toLowerCase(), d.slug.replace(/-/g, " ")];
    for (const k of keys) {
      if (k.length >= 4 && t.includes(k) && (!best || k.length > best.len)) best = { slug: d.slug, len: k.length };
    }
  }
  return best?.slug ?? null;
}

/** Calendar date of a date cell: "11/20/2026" (M/D/YYYY) or "2026-11-20". */
function cellDate(v: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v.trim());
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
}

/**
 * Turns a raw Booking subsystem export into economic rows. Only counts and
 * totals are kept; names and email addresses are never used or stored.
 *  - Tourism revenue: completed payments minus refunds, by payment month and destination.
 *  - Visitor spending: value of confirmed and completed bookings, by tour month and destination.
 *  - Tourism jobs and establishments (municipality-wide, per month): tour guides
 *    and tour operators with an active account at month end; operators that
 *    joined in the month are new establishments.
 * Only finished months are summarized, so each month is imported once. The
 * three kinds of rows have their own ids, so adding one kind later never
 * double-counts another.
 */
export function convertBookingExport(
  table: string[][],
  destinations: DestinationRef[],
): { table: string[][]; notice: string; stats: { accounts: number; bookings: number; payments: number } } {
  const head = table[0].map(normHeader);
  const col = (name: string) => head.indexOf(name);
  const [cType, cStatus, cAmount, cTitle, cCreated, cRole, cTourDate, cArchived] =
    ["record_type", "status", "amount", "tour_title", "created_at", "role", "tour_date", "archived_at"].map(col);
  const thisMonth = truncate(todayManila(), "month");
  const get = (r: string[], c: number) => (c >= 0 ? (r[c] ?? "").trim() : "");
  const money = (v: string) => Number(v.replace(/[,₱\s]/g, ""));

  type Money = { month: string; slug: string | null; total: number; count: number; refunds: number };
  const revenue = new Map<string, Money>();
  const spending = new Map<string, Money>();
  const people: { role: string; joined: string; left: string | null }[] = [];
  let accounts = 0, bookings = 0, payments = 0, unlinked = 0, current = 0, skipped = 0;
  const bump = (m: Map<string, Money>, month: string, slug: string | null, amount: number, refund = false) => {
    const key = `${month}|${slug ?? ""}`;
    const g = m.get(key) ?? { month, slug, total: 0, count: 0, refunds: 0 };
    if (refund) { g.total -= amount; g.refunds++; } else { g.total += amount; g.count++; }
    m.set(key, g);
  };

  for (const r of table.slice(1)) {
    const kind = get(r, cType).toLowerCase();
    const status = get(r, cStatus).toLowerCase();
    if (kind === "account") {
      accounts++;
      const joined = manilaDate(get(r, cCreated));
      const role = get(r, cRole).toLowerCase();
      if (joined && (role === "guide" || role === "operator")) {
        const left = status === "archived" ? manilaDate(get(r, cArchived)) ?? joined : null;
        people.push({ role, joined, left });
      }
      continue;
    }
    if (kind === "booking") {
      bookings++;
      const day = cellDate(get(r, cTourDate));
      const amount = money(get(r, cAmount));
      if (!["confirmed", "completed"].includes(status) || !day || !Number.isFinite(amount)) continue;
      const month = truncate(day, "month");
      if (month >= thisMonth) { current++; continue; }
      bump(spending, month, destinationForTitle(get(r, cTitle), destinations), amount);
      continue;
    }
    if (kind !== "payment") { skipped++; continue; }
    const amount = money(get(r, cAmount));
    const day = manilaDate(get(r, cCreated));
    if (!["completed", "refunded"].includes(status) || !Number.isFinite(amount) || !day) { skipped++; continue; }
    const month = truncate(day, "month");
    if (month >= thisMonth) { current++; continue; }
    payments++;
    const slug = destinationForTitle(get(r, cTitle), destinations);
    if (!slug) unlinked++;
    bump(revenue, month, slug, amount, status === "refunded");
  }

  const header = ["period_start", "period_end", "destination", "tourism_revenue", "visitor_spending",
    "jobs_direct", "active_establishments", "new_establishments", "data_basis", "notes", "event_id"];
  const out: string[][] = [header];
  const row = (month: string, slug: string | null, fields: Record<string, string>, notes: string, id: string) => {
    const v: Record<string, string> = {
      period_start: month, period_end: addDays(addMonths(month, 1), -1), destination: slug ?? "",
      data_basis: "documented", notes, event_id: id, ...fields,
    };
    out.push(header.map((h) => v[h] ?? ""));
  };
  const byKey = (a: Money, b: Money) => (a.month + (a.slug ?? "")).localeCompare(b.month + (b.slug ?? ""));
  const place = (slug: string | null) => slug ?? "municipality";

  let netZero = 0;
  for (const g of [...revenue.values()].sort(byKey)) {
    if (g.total <= 0) { netZero++; continue; }
    row(g.month, g.slug, { tourism_revenue: g.total.toFixed(2) },
      `Booking subsystem payments: ${g.count} completed${g.refunds ? `, ${g.refunds} refunded` : ""}`,
      `booking-revenue-${g.month.slice(0, 7)}-${place(g.slug)}`);
  }
  for (const g of [...spending.values()].sort(byKey)) {
    row(g.month, g.slug, { visitor_spending: g.total.toFixed(2) },
      `Booking subsystem bookings: ${g.count} confirmed or completed tour booking(s) in this month`,
      `booking-spending-${g.month.slice(0, 7)}-${place(g.slug)}`);
  }

  // Guides and operators per finished month, from the first account to last month
  let workforceMonths = 0;
  const firstJoin = people.map((p) => truncate(p.joined, "month")).sort()[0];
  for (let month = firstJoin; month && month < thisMonth; month = addMonths(month, 1)) {
    const end = addDays(addMonths(month, 1), -1);
    const activeAt = (role: string) => people.filter((p) => p.role === role && p.joined <= end && (!p.left || p.left > end)).length;
    const guides = activeAt("guide");
    const operators = activeAt("operator");
    const joined = people.filter((p) => p.role === "operator" && truncate(p.joined, "month") === month).length;
    if (!guides && !operators && !joined) continue;
    workforceMonths++;
    row(month, null, { jobs_direct: String(guides), active_establishments: String(operators), new_establishments: String(joined) },
      `Booking subsystem accounts at month end: ${guides} tour guide(s), ${operators} tour operator(s), ${joined} new operator(s)`,
      `booking-workforce-${month.slice(0, 7)}`);
  }

  const notice = [
    `Booking subsystem export recognized and turned into ${out.length - 1} economic row(s):`,
    `tourism revenue from ${payments} payment(s) (completed minus refunds),`,
    `visitor spending from ${[...spending.values()].reduce((s, g) => s + g.count, 0)} confirmed or completed booking(s),`,
    `and tour guides / tour operators for ${workforceMonths} month(s).`,
    `Names and email addresses in the ${accounts} account and ${bookings} booking row(s) were not stored: only counts and totals are kept.`,
    unlinked ? `${unlinked} payment(s) for tours not linked to a TIA-DAS destination are counted municipality-wide.` : "",
    current ? `${current} row(s) from the current month or later were left out; import them after the month ends.` : "",
    netZero ? `${netZero} month(s) with no net revenue after refunds were left out.` : "",
    skipped ? `${skipped} other row(s) were skipped.` : "",
  ].filter(Boolean).join(" ");
  return { table: out, notice, stats: { accounts, bookings, payments } };
}

/** Step 1: read the file and validate every row on its own (no database writes). */
export function parseCsvRows(
  type: CsvImportType,
  csvText: string,
  destinations: DestinationRef[] = [],
): { error?: string; notice?: string; origin?: CsvOrigin; rows: CsvRow[] } {
  if (!csvText.trim()) return { error: "The file is empty.", rows: [] };
  if (csvText.length > CSV_MAX_CHARS) return { error: "The file is too large. Split it into smaller files (up to 1,000 rows each).", rows: [] };

  const all = parseCsv(csvText);
  // Skip note lines at the top (TIA-DAS exports start with "# TIA-DAS export ...")
  const skipped = findHeaderRow(all);
  let table = all.slice(skipped);
  if (table.length < 2) return { error: "The file has no data rows under the header row.", rows: [] };

  // Raw Booking subsystem export: summarize its payments into revenue rows first
  let converted: string | undefined;
  const fileRows = table.length - 1;
  let booking: { accounts: number; bookings: number; payments: number } | null = null;
  if (isBookingExport(table[0])) {
    if (type.key !== "economic_activity") {
      return { error: "This is a Booking subsystem export. Choose Economic activity: its payments are imported as monthly tourism revenue.", rows: [] };
    }
    const c = convertBookingExport(table, destinations);
    if (c.table.length < 2) return { error: `No finished-month payments to import. ${c.notice}`, rows: [] };
    table = c.table;
    converted = c.notice;
    booking = c.stats;
  }

  // Subsystems may name columns differently ("Date", "Local visitors"): map each
  // header to its TIA-DAS column. Columns TIA-DAS does not use are skipped.
  const known = new Map(type.columns.map((c) => [c.name, c]));
  const acceptsNotes = known.has("notes");
  const ignoredCols: string[] = [];
  const headers = table[0].map((raw) => {
    const h = normHeader(raw);
    if (!h) return "";
    const col = resolveColumn(type, raw);
    if (col) return col.name;
    if (EXPORT_ONLY.has(h) || h === "notes") return h;
    ignoredCols.push(raw.trim());
    return "";
  });
  const renamed = table[0]
    .map((raw, i) => ({ raw: raw.trim(), to: headers[i] }))
    .filter(({ raw, to }) => to && normHeader(raw) !== to && !EXPORT_ONLY.has(to));
  const repeated = headers.filter((h, i) => h && headers.indexOf(h) !== i);
  if (repeated.length) return { error: `Column(s) appear more than once: ${[...new Set(repeated)].join(", ")}.`, rows: [] };
  const missing = type.columns.filter((c) => c.required && !headers.includes(c.name)).map((c) => c.name);
  if (missing.length) return { error: `Missing required column(s): ${missing.join(", ")}.`, rows: [] };

  // Drop the TOTAL row that TIA-DAS exports put at the bottom
  const body = table
    .slice(1)
    .map((cellsArr, i) => ({ cellsArr, row: skipped + i + 2 }))
    .filter(({ cellsArr }) => !/^total\b/i.test(cellsArr[0] ?? ""));
  if (body.length === 0) return { error: "The file has no data rows under the header row.", rows: [] };
  if (body.length > CSV_MAX_ROWS) return { error: `The file has ${body.length} rows. The limit is ${CSV_MAX_ROWS} rows per file.`, rows: [] };

  const system = headers.filter((h) => EXPORT_ONLY.has(h));
  const notes = [
    renamed.length && `Columns matched: ${renamed.map((r) => `${r.raw} → ${r.to}`).join(", ")}.`,
    ignoredCols.length && `Columns not used by TIA-DAS were skipped: ${ignoredCols.join(", ")}.`,
    system.length && `TIA-DAS export columns were skipped: ${system.join(", ")}.`,
  ].filter(Boolean);
  const notice = converted ?? (notes.length ? notes.join(" ") : undefined);

  // Destinations may be written as a code (bagasbas-beach) or a name (Bagasbas Beach)
  const bySlug = new Set(destinations.map((d) => d.slug));
  const byName = new Map(destinations.map((d) => [d.name.trim().toLowerCase(), d.slug]));
  const destCol = known.get("destination");

  const seen = new Map<string, number>();
  return {
    notice,
    origin: {
      kind: booking ? "booking_export" : "standard",
      fileRows,
      personalRowsRemoved: booking ? booking.accounts + booking.bookings : 0,
      summarizedFrom: booking ? booking.accounts + booking.bookings + booking.payments : null,
      ignoredColumns: ignoredCols,
    },
    rows: body.map(({ cellsArr, row }): CsvRow => {
      const cells: Record<string, string> = {};
      headers.forEach((h, j) => h && (cells[h] = cellsArr[j] ?? ""));
      const errors: string[] = [];
      if (cellsArr.length > headers.length && cellsArr.slice(headers.length).some((c) => c !== "")) {
        errors.push("the row has more cells than there are columns");
      }
      if (/^(true|1|yes)$/i.test(cells.is_demo ?? "")) {
        return { row, status: "error", message: "Demonstration data (is_demo = true); not imported as real data.", eventId: "", cells };
      }

      const raw: Record<string, unknown> = {};
      let givenId = "";
      let extraNotes: string | undefined;
      for (const h of headers) {
        const v = cells[h];
        if (!h || !v || EXPORT_ONLY.has(h)) continue;
        if (h === "event_id") {
          givenId = v;
          continue;
        }
        if (h === "notes" && !acceptsNotes) {
          if (v.length > 500) errors.push("notes: maximum of 500 characters");
          else if (containsPersonalIdentifier(v)) errors.push("notes: must not contain personal identifiers (emails, phone numbers)");
          else extraNotes = v;
          continue;
        }
        if (h === "destination" && destCol) {
          const lower = v.trim().toLowerCase();
          if (lower === "municipality-wide" || lower === "municipality wide") continue;
          raw.destination = bySlug.has(lower) ? lower : byName.get(lower) ?? lower;
          continue;
        }
        const r = convert(known.get(h)!, v);
        if (r.error) errors.push(r.error);
        else raw[h] = r.value;
      }
      for (const c of type.columns) {
        if (c.required && raw[c.name] === undefined && !errors.some((e) => e.startsWith(c.name))) {
          errors.push(`${c.name} is required`);
        }
      }
      if (givenId && !EVENT_ID_RE.test(givenId)) errors.push("event_id: use 1–120 letters, digits, . _ : -");
      if (errors.length) return { row, status: "error", message: errors.join("; "), eventId: givenId, cells };

      // A destination that is neither a known code nor a known name
      if (typeof raw.destination === "string" && !/^[a-z0-9-]{2,60}$/.test(raw.destination)) {
        return { row, status: "error", message: `Unknown destination '${cells.destination}'. Use a destination code or name listed on this page.`, eventId: givenId, cells };
      }

      const parsed = EVENT_SCHEMAS[type.key].safeParse(raw);
      if (!parsed.success) return { row, status: "error", message: zodMessage(parsed.error), eventId: givenId, cells };
      const data = parsed.data as Record<string, unknown>;

      const eventId = givenId || stableId(type.key, extraNotes ? { ...data, notes: extraNotes } : data);
      const first = seen.get(eventId);
      if (first) {
        return { row, status: "duplicate", message: `Same as row ${first} in this file; skipped.`, eventId, cells };
      }
      seen.set(eventId, row);
      return { row, status: "ready", eventId, cells, data, extraNotes };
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
      r.message = `Unknown destination '${r.cells.destination ?? slug}'. Use a destination code or name listed on this page.`;
    }
  }

  // Already imported from this source (same event id), unless that import
  // was undone: its records are archived, so the row may come in again.
  const ids = ready().map((r) => r.eventId);
  const done = new Set<string>();
  const check = new Map<string, Map<string, string[]>>(); // table -> record id -> event ids
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await logs
      .from("import_logs")
      .select("event_id, record_table, record_id")
      .eq("data_source_id", source.id)
      .eq("status", "accepted")
      .in("event_id", ids.slice(i, i + 200));
    for (const l of data ?? []) {
      if (!l.record_table || !l.record_id) { done.add(l.event_id); continue; }
      const t = check.get(l.record_table) ?? new Map<string, string[]>();
      t.set(l.record_id, [...(t.get(l.record_id) ?? []), l.event_id]);
      check.set(l.record_table, t);
    }
  }
  for (const [table, recs] of check) {
    const recIds = [...recs.keys()];
    for (let i = 0; i < recIds.length; i += 200) {
      const { data } = await logs.from(table).select("id").in("id", recIds.slice(i, i + 200)).is("archived_at", null);
      for (const rec of data ?? []) for (const e of recs.get(rec.id) ?? []) done.add(e);
    }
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
  origin?: CsvOrigin,
): Promise<void> {
  const by = importedBy.replace(/[^\p{L}\p{N} .,'-]/gu, "").slice(0, 80) || "unknown user";
  const table = EVENT_TABLE[type.key];
  const file = fileName.replace(/[^\w .()-]/g, "").slice(0, 80) || "upload.csv";

  const toRecord = (r: CsvRow) => {
    const { destination: _omit, ...fields } = r.data!;
    void _omit;
    const tag = `Imported from ${source.name} via CSV upload by ${by} (${file}, row ${r.row})`;
    const given = (fields.notes as string | undefined) ?? r.extraNotes;
    const notes = given ? `${given} — ${tag}` : tag;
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
      payload: id ? { event_id: r.eventId, event_type: type.key, data: r.data, csv: { file, row: r.row, origin } } : null,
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
