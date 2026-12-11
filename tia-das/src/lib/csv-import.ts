/**
 * CSV import of CONNECT-DAET subsystem data (client-safe definitions).
 *
 * A CSV upload is the file-based twin of the ingestion API
 * (/api/analytics/ingest): one CSV file holds one event type, its columns
 * are the same field names the API accepts, and every row goes through the
 * same validation, duplicate protection, Import Logs entry and PENDING
 * verification as an API event.
 */
import { toCsv } from "@/lib/csv";

export type CsvColumnType = "date" | "destination" | "int" | "number" | "text" | "enum";

export type CsvColumn = {
  name: string;
  type: CsvColumnType;
  required?: boolean;
  options?: string[];
  help: string;
  /** Other column names subsystems commonly use for this column */
  aliases?: string[];
};

export type CsvImportType = {
  /** Same as the ingestion API event_type */
  key: "tourist_arrivals" | "economic_activity" | "visitor_feedback" | "community_activity";
  label: string;
  description: string;
  /** Data module where the imported records appear */
  moduleKey: "arrivals" | "economic" | "social";
  columns: CsvColumn[];
  example: Record<string, string>;
  /** Plain-language rule checked across columns */
  rule?: string;
};

/** How a file was turned into rows: shown as the import journey and kept in Import Logs. */
export type CsvOrigin = {
  /** "booking_export" = raw Booking subsystem export summarized into revenue */
  kind: "booking_export" | "standard";
  /** Data rows in the uploaded file */
  fileRows: number;
  /** Rows about people (accounts, individual bookings): only counted, names and emails never stored */
  personalRowsRemoved: number;
  /** Source records (e.g. payments) summarized into the import rows, when summarized */
  summarizedFrom: number | null;
  /** Columns in the file that TIA-DAS does not use (never stored) */
  ignoredColumns: string[];
};

export const CSV_MAX_ROWS = 1000;
export const CSV_MAX_CHARS = 800_000;
/** Cookie that remembers the subsystem chosen last on the Import CSV page. */
export const CSV_SOURCE_COOKIE = "tiadas_csv_source";

const destination = (required = false): CsvColumn => ({
  name: "destination",
  type: "destination",
  required,
  help: required
    ? "Destination code or name, e.g. bagasbas-beach or Bagasbas Beach."
    : "Destination code or name, e.g. bagasbas-beach. Leave blank (or Municipality-wide) for municipality-wide figures.",
  aliases: ["destination_code", "destination_name", "site", "site_name", "location", "place", "attraction", "spot", "tourist_spot"],
});
const reportDate: CsvColumn = {
  name: "report_date",
  type: "date",
  required: true,
  help: "YYYY-MM-DD (or MM/DD/YYYY). Not in the future.",
  aliases: ["date", "reporting_date", "report_day", "visit_date", "day", "as_of"],
};
const notes: CsvColumn = { name: "notes", type: "text", help: "Optional, up to 500 characters.", aliases: ["note", "remarks", "remark", "comments", "comment"] };
const eventId: CsvColumn = {
  name: "event_id",
  type: "text",
  help: "Optional. The subsystem's own ID for the row. If blank, TIA-DAS makes one from the row's values so the same row is never imported twice.",
  aliases: ["reference", "reference_no", "ref", "ref_no", "external_id", "source_id", "record_id", "row_id"],
};

export const CSV_IMPORT_TYPES: CsvImportType[] = [
  {
    key: "tourist_arrivals",
    label: "Tourist arrivals",
    description: "Visitor counts per destination and date (e.g. from the Tourist Information, Booking or Tourist Rewards subsystem).",
    moduleKey: "arrivals",
    columns: [
      reportDate,
      destination(true),
      { name: "local_count", type: "int", required: true, help: "Whole number of local (Philippine resident) visitors.",
        aliases: ["local", "locals", "local_visitors", "local_tourists", "local_arrivals", "domestic", "domestic_visitors", "domestic_tourists"] },
      { name: "foreign_count", type: "int", required: true, help: "Whole number of foreign visitors.",
        aliases: ["foreign", "foreigners", "foreign_visitors", "foreign_tourists", "foreign_arrivals", "international", "international_visitors"] },
      notes,
      eventId,
    ],
    example: { report_date: "2026-11-30", destination: "bagasbas-beach", local_count: "120", foreign_count: "8", notes: "Weekend count", event_id: "" },
  },
  {
    key: "economic_activity",
    label: "Economic activity",
    description: "Visitor spending, revenue, jobs and establishments per period (e.g. from the Booking or E-Commerce subsystem).",
    moduleKey: "economic",
    columns: [
      { name: "period_start", type: "date", required: true, help: "YYYY-MM-DD (or MM/DD/YYYY).", aliases: ["start", "start_date", "from", "date_from", "period_from"] },
      { name: "period_end", type: "date", required: true, help: "On or after period_start.", aliases: ["end", "end_date", "to", "date_to", "period_to"] },
      destination(),
      { name: "visitor_spending", type: "number", help: "Pesos.", aliases: ["spending", "visitor_spend", "total_spending", "tourist_spending"] },
      { name: "tourism_revenue", type: "number", help: "Pesos.", aliases: ["revenue", "total_revenue", "sales", "total_sales", "gross_sales", "income"] },
      { name: "jobs_direct", type: "int", help: "Whole number.", aliases: ["direct_jobs", "direct_employment", "employees"] },
      { name: "jobs_indirect", type: "int", help: "Whole number.", aliases: ["indirect_jobs", "indirect_employment"] },
      { name: "active_establishments", type: "int", help: "Whole number.", aliases: ["establishments", "active_businesses", "businesses"] },
      { name: "new_establishments", type: "int", help: "Whole number.", aliases: ["new_businesses"] },
      { name: "data_basis", type: "enum", options: ["documented", "estimated"], help: "documented or estimated (blank = estimated).", aliases: ["basis"] },
      notes,
      eventId,
    ],
    example: { period_start: "2026-11-01", period_end: "2026-11-30", destination: "", visitor_spending: "250000", tourism_revenue: "", jobs_direct: "", jobs_indirect: "", active_establishments: "", new_establishments: "", data_basis: "documented", notes: "", event_id: "" },
    rule: "At least one economic figure per row.",
  },
  {
    key: "visitor_feedback",
    label: "Visitor feedback",
    description: "Average satisfaction and summarized feedback (e.g. from the Sentiment Analysis subsystem).",
    moduleKey: "social",
    columns: [
      reportDate,
      destination(),
      { name: "satisfaction_rating", type: "number", help: "Average from 1 to 5.", aliases: ["rating", "satisfaction", "average_rating", "avg_rating", "satisfaction_score"] },
      { name: "respondents", type: "int", help: "Required when satisfaction_rating is given.", aliases: ["responses", "respondent_count", "number_of_respondents", "reviews", "review_count"] },
      { name: "feedback_summary", type: "text", help: "Summary only — no names, emails or phone numbers.", aliases: ["summary", "feedback", "comments", "comment"] },
      eventId,
    ],
    example: { report_date: "2026-11-30", destination: "bagasbas-beach", satisfaction_rating: "4.3", respondents: "57", feedback_summary: "Positive on cleanliness; asks for more signage.", event_id: "" },
    rule: "satisfaction_rating or feedback_summary is required.",
  },
  {
    key: "community_activity",
    label: "Community activity",
    description: "Community participants, events and cultural activities (e.g. from the Events subsystem).",
    moduleKey: "social",
    columns: [
      reportDate,
      destination(),
      { name: "community_participants", type: "int", help: "Whole number.", aliases: ["participants", "attendees", "attendance"] },
      { name: "community_events", type: "int", help: "Whole number.", aliases: ["events", "event_count", "number_of_events"] },
      { name: "cultural_activities", type: "int", help: "Whole number.", aliases: ["cultural", "cultural_events"] },
      { name: "observation", type: "text", help: "Optional summary.", aliases: ["observations", "remarks", "summary"] },
      eventId,
    ],
    example: { report_date: "2026-11-30", destination: "provincial-capitol", community_participants: "340", community_events: "2", cultural_activities: "1", observation: "", event_id: "" },
    rule: "At least one indicator per row.",
  },
];

export function getCsvImportType(key: string | null | undefined): CsvImportType | null {
  return CSV_IMPORT_TYPES.find((t) => t.key === key) ?? null;
}

/** Template file content: header row plus one example row. */
export function csvTemplate(t: CsvImportType): string {
  const headers = t.columns.map((c) => c.name);
  return toCsv(headers, [headers.map((h) => t.example[h] ?? "")]) + "\r\n";
}

/** Which import type to suggest from a data module page. */
export const MODULE_IMPORT_TYPE: Partial<Record<string, CsvImportType["key"]>> = {
  arrivals: "tourist_arrivals",
  economic: "economic_activity",
  social: "visitor_feedback",
};

/** Header as written -> comparable form: "Local Visitors" -> "local_visitors". */
export const normHeader = (h: string) =>
  h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** The column a header means for this type of data (its own name or a known alias). */
export function resolveColumn(t: CsvImportType, header: string): CsvColumn | null {
  const h = normHeader(header);
  if (!h) return null;
  return t.columns.find((c) => c.name === h) ?? t.columns.find((c) => c.aliases?.includes(h)) ?? null;
}

/** First row that is not a "# note" line: the header row. */
export function findHeaderRow(table: string[][]): number {
  let i = 0;
  while (i < table.length && table[i][0]?.startsWith("#")) i++;
  return i;
}

/**
 * Guesses the type of data from a file's header row: the type whose
 * required columns are all present and that matches the most columns.
 * Returns null when no type fits or two types fit equally well.
 */
/**
 * A raw export of the Booking subsystem (accounts, bookings and payments in
 * one file, told apart by record_type). It holds no visitor counts, but its
 * payments give tourism revenue: see convertBookingExport.
 */
export function isBookingExport(headers: string[]): boolean {
  const h = new Set(headers.map(normHeader));
  return ["record_type", "amount", "status", "tour_title"].every((c) => h.has(c));
}

export function detectCsvType(headers: string[], types: CsvImportType[] = CSV_IMPORT_TYPES): CsvImportType | null {
  if (isBookingExport(headers)) return types.find((t) => t.key === "economic_activity") ?? null;
  const scored = types
    .map((t) => {
      const cols = new Set(headers.map((h) => resolveColumn(t, h)?.name).filter(Boolean) as string[]);
      const complete = t.columns.every((c) => !c.required || cols.has(c.name));
      // Columns every type has do not tell types apart
      const specific = [...cols].filter((c) => !["report_date", "destination", "notes", "event_id"].includes(c)).length;
      return { t, complete, specific };
    })
    .filter((x) => x.complete && x.specific > 0)
    .sort((a, b) => b.specific - a.specific);
  if (!scored.length || (scored[1] && scored[1].specific === scored[0].specific)) return null;
  return scored[0].t;
}

/** One figure in the "what was added" summary of an import. */
export type ImportFigure = { label: string; value: number; format: "count" | "peso" | "rating" };

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(String(v).replace(/[,₱\s]/g, ""));
  return Number.isFinite(x) ? x : null;
};

/**
 * What a set of imported rows adds up to, keyed by TIA-DAS column names
 * (works for the cells shown on screen and for the data kept in Import Logs).
 */
export function summarizeImport(
  typeKey: string,
  rows: Record<string, unknown>[],
): { figures: ImportFigure[]; from: string | null; to: string | null; destinations: number; municipalityWide: boolean } {
  const sum = (k: string) => rows.reduce<number | null>((s, r) => (n(r[k]) === null ? s : (s ?? 0) + n(r[k])!), null);
  const figures: ImportFigure[] = [];
  const add = (label: string, value: number | null, format: ImportFigure["format"] = "count") => {
    if (value !== null) figures.push({ label, value, format });
  };
  if (typeKey === "tourist_arrivals") {
    const local = sum("local_count"), foreign = sum("foreign_count");
    add("Visitors", local === null && foreign === null ? null : (local ?? 0) + (foreign ?? 0));
    add("Local visitors", local);
    add("Foreign visitors", foreign);
  } else if (typeKey === "economic_activity") {
    add("Tourism revenue", sum("tourism_revenue"), "peso");
    add("Visitor spending", sum("visitor_spending"), "peso");
    // Jobs and active establishments are month-end counts: show the latest month, not a sum
    const latest = (k: string) => {
      const withValue = rows.filter((r) => n(r[k]) !== null).sort((a, b) => String(b.period_start).localeCompare(String(a.period_start)));
      return withValue.length ? rows.filter((r) => r.period_start === withValue[0].period_start).reduce((s, r) => s + (n(r[k]) ?? 0), 0) : null;
    };
    add("Tourism jobs (latest month)", latest("jobs_direct"));
    add("Establishments (latest month)", latest("active_establishments"));
    add("New establishments", sum("new_establishments"));
  } else if (typeKey === "visitor_feedback") {
    const resp = sum("respondents");
    const weighted = rows.reduce((s, r) => s + (n(r.satisfaction_rating) ?? 0) * (n(r.respondents) ?? 0), 0);
    add("Respondents", resp);
    add("Average satisfaction", resp ? weighted / resp : null, "rating");
  } else if (typeKey === "community_activity") {
    add("Community participants", sum("community_participants"));
    add("Community events", sum("community_events"));
    add("Cultural activities", sum("cultural_activities"));
  }
  const dates = rows
    .flatMap((r) => [r.report_date, r.period_start, r.period_end])
    .filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const dests = new Set(rows.map((r) => String(r.destination ?? "").trim()).filter(Boolean));
  return {
    figures,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    destinations: dests.size,
    municipalityWide: rows.some((r) => !String(r.destination ?? "").trim()),
  };
}
