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
check(!EVENT_SCHEMAS.environmental_reading.safeParse({ report_date: "2026-01-01", waste_kg: 5, waste_recycled_kg: 6 }).success, "recycled > waste rejected");
check(!EVENT_SCHEMAS.economic_activity.safeParse({ period_start: "2026-02-01", period_end: "2026-01-31", tourism_revenue: 1 }).success, "period end before start rejected");
const k = generateApiKey();
check(k.key.startsWith("tiadas_") && hashApiKey(k.key) === k.hash && k.hash.length === 64, "API key generation and SHA-256 hashing");

// ---- CSV and validation ----
check(csvCell("=HYPERLINK(1)") === "'=HYPERLINK(1)", "CSV formula injection neutralized");
check(csvCell("-12.5") === "-12.5", "negative numbers preserved in CSV");
check(csvCell('a,"b"') === '"a,""b"""', "CSV quoting");
check(passwordError("short") !== null && passwordError("Str0ng!Passw0rd") === null, "password policy");
check(containsPersonalIdentifier("email juan@x.com") && !containsPersonalIdentifier("great beach"), "personal identifier detector");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
