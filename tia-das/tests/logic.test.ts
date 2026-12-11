/**
 * Unit checks for pure logic: forecasting, reporting periods, ingest
 * validation, CSV safety and input validation.
 * Run: npm run test:logic
 */
import { forecastMonthly } from "../src/lib/analytics/forecast";
import { pctChange } from "../src/lib/analytics/metrics";
import { resolvePeriod, bucketRange, truncate, addMonths } from "../src/lib/period";
import { EnvelopeSchema, EVENT_SCHEMAS, generateApiKey, hashApiKey } from "../src/lib/ingest";
import { csvCell } from "../src/lib/csv";
import { detectCsvType, getCsvImportType, resolveColumn } from "../src/lib/csv-import";
import { parseCsvRows } from "../src/lib/csv-import-server";
import { passwordError, containsPersonalIdentifier } from "../src/lib/validation";

let failed = 0;
let passed = 0;
const check = (cond: boolean, name: string) => {
  if (cond) passed++;
  else failed++;
  console.log(cond ? "PASS" : "FAIL", name);
};

// ---- forecasting ----
const hist = Array.from({ length: 30 }, (_, i) => ({ month: addMonths("2024-01-01", i), value: 1000 + i * 20 + (i % 12 === 4 ? 400 : 0) }));
const r = forecastMonthly(hist, 6);
check(r.ok && r.points.length === 6 && r.seasonal, "seasonal forecast with 30 months of history");
if (r.ok) {
  check(r.points[0].month === "2026-07-01", "first projected month follows last recorded month");
  check(r.points.every((p) => p.lower <= p.value && p.value <= p.upper && p.lower >= 0), "intervals contain projection and are non-negative");
  check(r.mape !== null && r.mape < 20, "back-test error is reasonable on a clean series");
}
check(!forecastMonthly(hist.slice(0, 5), 3).ok, "refuses to forecast with fewer than 6 months");
const lin = forecastMonthly(hist.slice(0, 10), 3);
check(lin.ok && !lin.seasonal, "uses linear trend for 6–23 months");

// ---- metrics ----
check(pctChange(110, 100) === 10, "percentage change");
check(pctChange(5, 0) === null && pctChange(null, 5) === null, "percentage change undefined for zero/missing base");

// ---- periods ----
const monthly = resolvePeriod({ period: "monthly" });
check(monthly.grain === "month" && monthly.start.endsWith("-01"), "monthly period starts on the 1st");
const custom = resolvePeriod({ period: "custom", start: "2025-03-10", end: "2025-03-20" });
check(custom.grain === "day" && custom.prevStart === "2025-02-27" && custom.prevEnd === "2025-03-09", "previous period has equal length");
check(truncate("2026-12-03", "week") === "2026-11-30", "weeks start on Monday (same as Postgres)");
check(truncate("2026-08-15", "quarter") === "2026-07-01", "quarter truncation");
check(bucketRange("2026-01-15", "2026-03-02", "month").length === 3, "gap-free month buckets");

// ---- ingest validation ----
check(EnvelopeSchema.safeParse({ event_id: "abc-1", event_type: "tourist_arrivals", data: {} }).success, "valid envelope");
check(!EnvelopeSchema.safeParse({ event_id: "a b", event_type: "tourist_arrivals", data: {} }).success, "invalid event_id rejected");
check(!EnvelopeSchema.safeParse({ event_id: "x", event_type: "drop_table", data: {} }).success, "unknown event type rejected");
const arr = { report_date: "2026-01-01", destination: "bagasbas-beach", local_count: 5, foreign_count: 1 };
check(EVENT_SCHEMAS.tourist_arrivals.safeParse(arr).success, "valid arrivals event");
check(!EVENT_SCHEMAS.tourist_arrivals.safeParse({ ...arr, tourist_name: "Juan" }).success, "unknown (personal) fields rejected");
check(!EVENT_SCHEMAS.tourist_arrivals.safeParse({ ...arr, report_date: "2099-01-01" }).success, "future reporting date rejected");
check(!EVENT_SCHEMAS.tourist_arrivals.safeParse({ ...arr, local_count: -5 }).success, "negative counts rejected");
check(!EVENT_SCHEMAS.visitor_feedback.safeParse({ report_date: "2026-01-01", feedback_summary: "call 09171234567" }).success, "phone numbers in text rejected");
check(!EVENT_SCHEMAS.visitor_feedback.safeParse({ report_date: "2026-01-01", satisfaction_rating: 4 }).success, "rating requires respondents");
check(!EnvelopeSchema.safeParse({ event_id: "x", event_type: "environmental_reading", data: {} }).success, "environmental events no longer accepted");
check(!EVENT_SCHEMAS.economic_activity.safeParse({ period_start: "2026-02-01", period_end: "2026-01-31", tourism_revenue: 1 }).success, "period end before start rejected");
const k = generateApiKey();
check(k.key.startsWith("tiadas_") && hashApiKey(k.key) === k.hash && k.hash.length === 64, "API key generation and SHA-256 hashing");

// ---- CSV and validation ----
check(csvCell("=HYPERLINK(1)") === "'=HYPERLINK(1)", "CSV formula injection neutralized");
check(csvCell("-12.5") === "-12.5", "negative numbers preserved in CSV");
check(csvCell('a,"b"') === '"a,""b"""', "CSV quoting");
check(passwordError("short") !== null && passwordError("Str0ng!Passw0rd") === null, "password policy");
check(containsPersonalIdentifier("email juan@x.com") && !containsPersonalIdentifier("great beach"), "personal identifier detector");
check(detectCsvType(["Date", "Site", "Local Visitors", "Foreign Visitors"])?.key === "tourist_arrivals", "CSV type detected from renamed arrival columns");
check(detectCsvType(["Start Date", "End Date", "Revenue"])?.key === "economic_activity", "CSV type detected for economic data");
check(detectCsvType(["date", "rating", "responses", "summary"])?.key === "visitor_feedback", "CSV type detected for visitor feedback");
check(detectCsvType(["date", "participants", "events"])?.key === "community_activity", "CSV type detected for community activity");
check(detectCsvType(["date", "waste_kg"]) === null, "environmental files are not recognized");
check(resolveColumn(getCsvImportType("tourist_arrivals")!, "Local-Visitors")?.name === "local_count", "CSV column aliases resolve");
{
  const t = getCsvImportType("tourist_arrivals")!;
  const r = parseCsvRows(t, "Date,Destination,Local,Foreign,Tourist Name\n2026-01-05,Bagasbas Beach,10,2,Juan\n", [{ slug: "bagasbas-beach", name: "Bagasbas Beach" }]);
  const row = r.rows[0];
  check(!r.error && row?.status === "ready" && row.data?.destination === "bagasbas-beach" && row.data?.local_count === 10, "CSV with renamed columns and destination name parses");
  check(Boolean(r.notice?.includes("Tourist Name")) && !JSON.stringify(row?.data).includes("Juan"), "unused CSV columns are skipped, not stored");
}
{
  // Raw Booking subsystem export -> monthly tourism revenue; personal rows never used
  const csv = [
    "record_type,record_id,created_at,account_name,email,status,amount,tour_title",
    "account,a1,2026-01-02 01:00:00+00,Test Person,test@example.com,active,,",
    "booking,b1,2026-01-03 01:00:00+00,Test Person,test@example.com,confirmed,500,Bagasbas Beach Surf Lesson",
    "payment,p1,2026-01-04 01:00:00+00,,,completed,500,Bagasbas Beach Surf Lesson",
    "payment,p2,2026-01-05 01:00:00+00,,,completed,300,Bagasbas Beach Surf Lesson",
    "payment,p3,2026-01-06 01:00:00+00,,,refunded,100,Bagasbas Beach Surf Lesson",
    "payment,p4,2026-02-01 01:00:00+00,,,completed,200,Unlisted Island Tour",
  ].join("\n");
  check(detectCsvType(csv.split("\n")[0].split(","))?.key === "economic_activity", "Booking export detected as economic data");
  const r = parseCsvRows(getCsvImportType("economic_activity")!, csv, [{ slug: "bagasbas-beach", name: "Bagasbas Beach" }]);
  const jan = r.rows.find((x) => x.cells.destination === "bagasbas-beach");
  check(!r.error && r.rows.length === 2 && jan?.data?.tourism_revenue === 700, "Booking payments summarized per month and destination, minus refunds");
  check(!JSON.stringify(r.rows).includes("example.com") && !JSON.stringify(r.rows).includes("Test Person"), "Booking export names and emails are not imported");
}
{
  // Booking export: bookings -> visitor spending; guides/operators -> jobs and establishments
  const csv = [
    "record_type,created_at,account_name,email,role,status,amount,tour_title,tour_date,archived_at",
    "account,2026-01-02 01:00:00+00,Guide One,g1@example.com,guide,active,,,,",
    "account,2026-01-03 01:00:00+00,Guide Two,g2@example.com,guide,archived,,,,2026-02-10 01:00:00+00",
    "account,2026-02-03 01:00:00+00,Op One,o1@example.com,operator,active,,,,",
    "account,2026-01-04 01:00:00+00,Tourist,t@example.com,tourist,active,,,,",
    "booking,2026-01-05 01:00:00+00,Tourist,t@example.com,,confirmed,400,Bagasbas Beach Surf,1/20/2026,",
    "booking,2026-01-06 01:00:00+00,Tourist,t@example.com,,cancelled,900,Bagasbas Beach Surf,1/21/2026,",
  ].join("\n");
  const r = parseCsvRows(getCsvImportType("economic_activity")!, csv, [{ slug: "bagasbas-beach", name: "Bagasbas Beach" }]);
  const spend = r.rows.find((x) => x.eventId === "booking-spending-2026-01-bagasbas-beach");
  const jan = r.rows.find((x) => x.eventId === "booking-workforce-2026-01");
  const feb = r.rows.find((x) => x.eventId === "booking-workforce-2026-02");
  check(spend?.status === "ready" && spend.data?.visitor_spending === 400, "Confirmed bookings become visitor spending (cancelled left out)");
  check(jan?.data?.jobs_direct === 2 && jan.data?.active_establishments === 0, "Guides at month end become tourism jobs");
  check(feb?.data?.jobs_direct === 1 && feb.data?.active_establishments === 1 && feb.data?.new_establishments === 1, "Archived guides leave; new operators become establishments");
  check(!JSON.stringify(r.rows).includes("example.com"), "Booking export accounts are only counted, never stored");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
