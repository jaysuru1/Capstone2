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
};

export type CsvImportType = {
  /** Same as the ingestion API event_type */
  key: "tourist_arrivals" | "economic_activity" | "visitor_feedback" | "community_activity" | "environmental_reading";
  label: string;
  description: string;
  /** Data module where the imported records appear */
  moduleKey: "arrivals" | "economic" | "social" | "environmental";
  columns: CsvColumn[];
  example: Record<string, string>;
  /** Plain-language rule checked across columns */
  rule?: string;
};

export const CSV_MAX_ROWS = 1000;
export const CSV_MAX_CHARS = 800_000;

const destination = (required = false): CsvColumn => ({
  name: "destination",
  type: "destination",
  required,
  help: required
    ? "Destination code (slug), e.g. bagasbas-beach."
    : "Destination code (slug), e.g. bagasbas-beach. Leave blank for municipality-wide figures.",
});
const reportDate: CsvColumn = { name: "report_date", type: "date", required: true, help: "YYYY-MM-DD (or MM/DD/YYYY). Not in the future." };
const eventId: CsvColumn = {
  name: "event_id",
  type: "text",
  help: "Optional. The subsystem's own ID for the row. If blank, TIA-DAS makes one from the row's values so the same row is never imported twice.",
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
      { name: "local_count", type: "int", required: true, help: "Whole number of local (Philippine resident) visitors." },
      { name: "foreign_count", type: "int", required: true, help: "Whole number of foreign visitors." },
      { name: "notes", type: "text", help: "Optional, up to 500 characters." },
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
      { name: "period_start", type: "date", required: true, help: "YYYY-MM-DD (or MM/DD/YYYY)." },
      { name: "period_end", type: "date", required: true, help: "On or after period_start." },
      destination(),
      { name: "visitor_spending", type: "number", help: "Pesos." },
      { name: "tourism_revenue", type: "number", help: "Pesos." },
      { name: "jobs_direct", type: "int", help: "Whole number." },
      { name: "jobs_indirect", type: "int", help: "Whole number." },
      { name: "active_establishments", type: "int", help: "Whole number." },
      { name: "new_establishments", type: "int", help: "Whole number." },
      { name: "data_basis", type: "enum", options: ["documented", "estimated"], help: "documented or estimated (blank = estimated)." },
      { name: "notes", type: "text", help: "Optional, up to 500 characters." },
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
      { name: "satisfaction_rating", type: "number", help: "Average from 1 to 5." },
      { name: "respondents", type: "int", help: "Required when satisfaction_rating is given." },
      { name: "feedback_summary", type: "text", help: "Summary only — no names, emails or phone numbers." },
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
      { name: "community_participants", type: "int", help: "Whole number." },
      { name: "community_events", type: "int", help: "Whole number." },
      { name: "cultural_activities", type: "int", help: "Whole number." },
      { name: "observation", type: "text", help: "Optional summary." },
      eventId,
    ],
    example: { report_date: "2026-11-30", destination: "provincial-capitol", community_participants: "340", community_events: "2", cultural_activities: "1", observation: "", event_id: "" },
    rule: "At least one indicator per row.",
  },
  {
    key: "environmental_reading",
    label: "Environmental readings",
    description: "Waste, water, electricity and site condition readings.",
    moduleKey: "environmental",
    columns: [
      reportDate,
      destination(),
      { name: "waste_kg", type: "number", help: "Kilograms." },
      { name: "waste_recycled_kg", type: "number", help: "Kilograms; not more than waste_kg." },
      { name: "waste_collection_compliance", type: "number", help: "Percent, 0 to 100." },
      { name: "water_m3", type: "number", help: "Cubic meters." },
      { name: "electricity_kwh", type: "number", help: "kWh." },
      { name: "water_quality", type: "enum", options: ["good", "fair", "poor"], help: "good, fair or poor." },
      { name: "cleanliness_score", type: "number", help: "1 to 5." },
      { name: "observation", type: "text", help: "Optional summary." },
      eventId,
    ],
    example: { report_date: "2026-11-30", destination: "bagasbas-beach", waste_kg: "420", waste_recycled_kg: "150", waste_collection_compliance: "92", water_m3: "", electricity_kwh: "", water_quality: "good", cleanliness_score: "4", observation: "", event_id: "" },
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
  environmental: "environmental_reading",
};
