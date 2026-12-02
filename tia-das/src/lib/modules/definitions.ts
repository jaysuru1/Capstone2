/**
 * Data-management module definitions (client-safe, data only).
 * Each module maps to one database table. Forms, tables, filters and
 * server-side validation are all generated from these definitions, so a
 * field is declared once and behaves the same everywhere.
 */

export type FieldType =
  | "date"
  | "int"
  | "decimal"
  | "text"
  | "textarea"
  | "select"
  | "destination"
  | "source";

export type FieldDef = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  step?: string;
  options?: { value: string; label: string }[];
  help?: string;
  placeholder?: string;
  /** Show in the list table */
  list?: boolean;
  /** Format hint for list display */
  format?: "peso" | "number" | "decimal" | "rating" | "percent" | "badge";
  /** Columns that span the full form width */
  wide?: boolean;
};

export type ModuleKey =
  | "arrivals"
  | "economic"
  | "social"
  | "environmental"
  | "governance-indicators"
  | "destinations";

export type ModuleDef = {
  key: ModuleKey;
  table: string;
  title: string;
  singular: string;
  description: string;
  /** Date column used for filtering and default ordering */
  dateField: string | null;
  hasVerification: boolean;
  hasDestination: boolean;
  /** Text columns searched by the search box */
  searchFields: string[];
  /** Which roles may create/edit (DB policies enforce the same) */
  writeRoles: ("admin" | "encoder")[];
  fields: FieldDef[];
};

/** Tourism records: only Data Encoders add or edit. */
const WRITE_ALL: ModuleDef["writeRoles"] = ["encoder"];

export const MODULES: Record<ModuleKey, ModuleDef> = {
  arrivals: {
    key: "arrivals",
    table: "tourist_arrivals",
    title: "Tourist Arrivals",
    singular: "arrival record",
    description:
      "Aggregated visitor counts per destination and date, split into local (Philippine residents) and foreign visitors. No personal data is recorded.",
    dateField: "report_date",
    hasVerification: true,
    hasDestination: true,
    searchFields: ["notes"],
    writeRoles: WRITE_ALL,
    fields: [
      { name: "report_date", label: "Reporting date", type: "date", required: true, list: true },
      { name: "destination_id", label: "Destination", type: "destination", required: true, list: true },
      { name: "local_count", label: "Local visitors", type: "int", required: true, min: 0, max: 1000000, list: true, format: "number" },
      { name: "foreign_count", label: "Foreign visitors", type: "int", required: true, min: 0, max: 1000000, list: true, format: "number" },
      { name: "data_source_id", label: "Data source", type: "source" },
      { name: "notes", label: "Notes", type: "textarea", maxLength: 2000, wide: true },
    ],
  },
  economic: {
    key: "economic",
    table: "economic_records",
    title: "Economic Impact",
    singular: "economic record",
    description:
      "Visitor spending, tourism revenue, employment and business activity per reporting period. Mark each figure as documented (from official records) or estimated.",
    dateField: "period_start",
    hasVerification: true,
    hasDestination: true,
    searchFields: ["notes"],
    writeRoles: WRITE_ALL,
    fields: [
      { name: "period_start", label: "Period start", type: "date", required: true, list: true },
      { name: "period_end", label: "Period end", type: "date", required: true, list: true },
      { name: "destination_id", label: "Destination (blank = municipality-wide)", type: "destination", list: true },
      {
        name: "data_basis",
        label: "Data basis",
        type: "select",
        required: true,
        list: true,
        format: "badge",
        options: [
          { value: "documented", label: "Documented (official records)" },
          { value: "estimated", label: "Estimated" },
        ],
        help: "Documented = from permits, receipts, payroll or other official records. Estimated = computed or projected.",
      },
      { name: "visitor_spending", label: "Visitor spending (₱)", type: "decimal", min: 0, step: "0.01", list: true, format: "peso" },
      { name: "tourism_revenue", label: "Tourism-generated revenue (₱)", type: "decimal", min: 0, step: "0.01", list: true, format: "peso" },
      { name: "jobs_direct", label: "Direct tourism jobs", type: "int", min: 0, list: true, format: "number" },
      { name: "jobs_indirect", label: "Indirect tourism jobs", type: "int", min: 0, format: "number" },
      { name: "active_establishments", label: "Active tourism establishments", type: "int", min: 0, format: "number" },
      { name: "new_establishments", label: "New establishments this period", type: "int", min: 0, format: "number" },
      { name: "data_source_id", label: "Data source", type: "source" },
      { name: "notes", label: "Notes / basis of estimate", type: "textarea", maxLength: 2000, wide: true },
    ],
  },
  social: {
    key: "social",
    table: "social_records",
    title: "Social Impact",
    singular: "social impact record",
    description:
      "Visitor satisfaction, summarized feedback, community participation and cultural preservation activities. Feedback must be summarized — never paste names or contact details.",
    dateField: "report_date",
    hasVerification: true,
    hasDestination: true,
    searchFields: ["feedback_summary", "observation", "notes"],
    writeRoles: WRITE_ALL,
    fields: [
      { name: "report_date", label: "Reporting date", type: "date", required: true, list: true },
      { name: "destination_id", label: "Destination (blank = municipality-wide)", type: "destination", list: true },
      { name: "satisfaction_rating", label: "Average satisfaction (1–5)", type: "decimal", min: 1, max: 5, step: "0.01", list: true, format: "rating" },
      { name: "respondents", label: "Number of respondents", type: "int", min: 0, list: true, format: "number", help: "Required when a satisfaction rating is entered." },
      { name: "community_participants", label: "Community participants", type: "int", min: 0, list: true, format: "number" },
      { name: "community_events", label: "Community events held", type: "int", min: 0, format: "number" },
      { name: "cultural_activities", label: "Cultural preservation activities", type: "int", min: 0, format: "number" },
      { name: "data_source_id", label: "Data source", type: "source" },
      { name: "feedback_summary", label: "Tourist feedback summary", type: "textarea", maxLength: 2000, wide: true },
      { name: "observation", label: "Social impact observations", type: "textarea", maxLength: 2000, wide: true },
      { name: "notes", label: "Notes", type: "textarea", maxLength: 2000, wide: true },
    ],
  },
  environmental: {
    key: "environmental",
    table: "environmental_records",
    title: "Environmental Impact",
    singular: "environmental record",
    description:
      "Resource consumption, waste generation and management, and environmental monitoring results at tourism sites.",
    dateField: "report_date",
    hasVerification: true,
    hasDestination: true,
    searchFields: ["observation", "notes"],
    writeRoles: WRITE_ALL,
    fields: [
      { name: "report_date", label: "Reporting date", type: "date", required: true, list: true },
      { name: "destination_id", label: "Destination (blank = municipality-wide)", type: "destination", list: true },
      { name: "waste_kg", label: "Waste generated (kg)", type: "decimal", min: 0, step: "0.01", list: true, format: "number" },
      { name: "waste_recycled_kg", label: "Waste recycled / diverted (kg)", type: "decimal", min: 0, step: "0.01", list: true, format: "number" },
      { name: "waste_collection_compliance", label: "Waste collection compliance (%)", type: "decimal", min: 0, max: 100, step: "0.01", format: "percent" },
      { name: "water_m3", label: "Water consumption (m³)", type: "decimal", min: 0, step: "0.01", format: "number" },
      { name: "electricity_kwh", label: "Electricity consumption (kWh)", type: "decimal", min: 0, step: "0.01", format: "number" },
      {
        name: "water_quality",
        label: "Water quality result",
        type: "select",
        list: true,
        format: "badge",
        options: [
          { value: "good", label: "Good" },
          { value: "fair", label: "Fair" },
          { value: "poor", label: "Poor" },
        ],
      },
      { name: "cleanliness_score", label: "Site cleanliness score (1–5)", type: "decimal", min: 1, max: 5, step: "0.01", list: true, format: "rating" },
      { name: "data_source_id", label: "Data source", type: "source" },
      { name: "observation", label: "Sustainability observations", type: "textarea", maxLength: 2000, wide: true },
      { name: "notes", label: "Notes", type: "textarea", maxLength: 2000, wide: true },
    ],
  },
  "governance-indicators": {
    key: "governance-indicators",
    table: "governance_indicators",
    title: "Governance Indicators",
    singular: "governance indicator",
    description: "Compliance and monitoring indicators with targets and actual results per period.",
    dateField: "period_start",
    hasVerification: true,
    hasDestination: true,
    searchFields: ["indicator", "notes"],
    writeRoles: WRITE_ALL,
    fields: [
      { name: "period_start", label: "Period start", type: "date", required: true, list: true },
      { name: "period_end", label: "Period end", type: "date", required: true },
      { name: "indicator", label: "Indicator", type: "text", required: true, maxLength: 200, list: true, wide: true },
      {
        name: "category",
        label: "Category",
        type: "select",
        required: true,
        list: true,
        format: "badge",
        options: [
          { value: "reporting", label: "Reporting" },
          { value: "verification", label: "Verification" },
          { value: "compliance", label: "Compliance" },
          { value: "transparency", label: "Transparency" },
          { value: "other", label: "Other" },
        ],
      },
      { name: "target_value", label: "Target", type: "decimal", min: 0, step: "0.01", list: true, format: "decimal" },
      { name: "actual_value", label: "Actual", type: "decimal", min: 0, step: "0.01", list: true, format: "decimal" },
      { name: "unit", label: "Unit", type: "text", maxLength: 40 },
      {
        name: "compliance_status",
        label: "Compliance status",
        type: "select",
        required: true,
        list: true,
        format: "badge",
        options: [
          { value: "compliant", label: "Compliant" },
          { value: "partially_compliant", label: "Partially compliant" },
          { value: "non_compliant", label: "Non-compliant" },
          { value: "not_assessed", label: "Not assessed" },
        ],
      },
      { name: "destination_id", label: "Destination (optional)", type: "destination" },
      { name: "data_source_id", label: "Data source", type: "source" },
      { name: "notes", label: "Notes", type: "textarea", maxLength: 2000, wide: true },
    ],
  },
  destinations: {
    key: "destinations",
    table: "destinations",
    title: "Tourism Destinations",
    singular: "destination",
    description: "Destinations monitored by TIA-DAS. Capacity is used to compute visitor pressure.",
    dateField: null,
    hasVerification: false,
    hasDestination: false,
    searchFields: ["name", "barangay", "description"],
    writeRoles: ["admin"],
    fields: [
      { name: "name", label: "Name", type: "text", required: true, maxLength: 150, list: true },
      { name: "slug", label: "Code (slug)", type: "text", required: true, maxLength: 60, list: true, help: "Lowercase letters, numbers and dashes. Used by subsystems in the ingest API.", placeholder: "bagasbas-beach" },
      {
        name: "category",
        label: "Category",
        type: "select",
        required: true,
        list: true,
        format: "badge",
        options: [
          { value: "beach", label: "Beach" },
          { value: "heritage", label: "Heritage" },
          { value: "religious", label: "Religious" },
          { value: "market", label: "Market" },
          { value: "park", label: "Park" },
          { value: "nature", label: "Nature" },
          { value: "event_venue", label: "Event venue" },
          { value: "government", label: "Government" },
          { value: "other", label: "Other" },
        ],
      },
      { name: "barangay", label: "Barangay", type: "text", maxLength: 100, list: true },
      { name: "daily_capacity", label: "Assessed daily carrying capacity (visitors)", type: "int", min: 1, list: true, format: "number" },
      { name: "description", label: "Description", type: "textarea", maxLength: 2000, wide: true },
      { name: "notes", label: "Notes", type: "textarea", maxLength: 2000, wide: true },
    ],
  },
};

export function getModule(key: string): ModuleDef | null {
  return (MODULES as Record<string, ModuleDef>)[key] ?? null;
}
