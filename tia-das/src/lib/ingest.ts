import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { todayManila } from "@/lib/period";
import { containsPersonalIdentifier } from "@/lib/validation";

/* ------------------------------------------------------------------ */
/* API keys                                                            */
/* ------------------------------------------------------------------ */
export const API_KEY_PREFIX = "tiadas_";

export function generateApiKey(): { key: string; hash: string; prefix: string } {
  const key = API_KEY_PREFIX + randomBytes(32).toString("base64url");
  return { key, hash: hashApiKey(key), prefix: key.slice(0, 14) };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}


/* ------------------------------------------------------------------ */
/* Event validation (strict: unknown fields are rejected, so personal  */
/* data cannot be smuggled into the database)                          */
/* ------------------------------------------------------------------ */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine((d) => !Number.isNaN(Date.parse(d + "T00:00:00Z")), "invalid date")
  .refine((d) => d <= todayManila(), "cannot be in the future")
  .refine((d) => d >= "2000-01-01", "too far in the past");
const slug = z.string().regex(/^[a-z0-9-]{2,60}$/, "must be a destination code (slug)");
const count = z.number().int().min(0).max(10_000_000);
const money = z.number().min(0).max(1e13);
const qty = z.number().min(0).max(1e12);
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine((s) => !containsPersonalIdentifier(s), "must not contain personal identifiers (emails, phone numbers)");

const atLeastOne = (keys: string[]) => (o: Record<string, unknown>) => keys.some((k) => o[k] !== undefined && o[k] !== null);

export const EVENT_SCHEMAS = {
  tourist_arrivals: z
    .object({ report_date: isoDate, destination: slug, local_count: count, foreign_count: count, notes: text(500).optional() })
    .strict(),
  economic_activity: z
    .object({
      period_start: isoDate, period_end: isoDate, destination: slug.optional(),
      visitor_spending: money.optional(), tourism_revenue: money.optional(),
      jobs_direct: count.optional(), jobs_indirect: count.optional(),
      active_establishments: count.optional(), new_establishments: count.optional(),
      data_basis: z.enum(["documented", "estimated"]).default("estimated"), notes: text(500).optional(),
    })
    .strict()
    .refine((o) => o.period_end >= o.period_start, "period_end must be on or after period_start")
    .refine(atLeastOne(["visitor_spending", "tourism_revenue", "jobs_direct", "jobs_indirect", "active_establishments", "new_establishments"]),
      "at least one economic figure is required"),
  visitor_feedback: z
    .object({
      report_date: isoDate, destination: slug.optional(),
      satisfaction_rating: z.number().min(1).max(5).optional(), respondents: count.optional(),
      feedback_summary: text(2000).optional(),
    })
    .strict()
    .refine((o) => o.satisfaction_rating === undefined || (o.respondents ?? 0) > 0, "respondents is required with satisfaction_rating")
    .refine(atLeastOne(["satisfaction_rating", "feedback_summary"]), "satisfaction_rating or feedback_summary is required"),
  community_activity: z
    .object({
      report_date: isoDate, destination: slug.optional(),
      community_participants: count.optional(), community_events: count.optional(), cultural_activities: count.optional(),
      observation: text(2000).optional(),
    })
    .strict()
    .refine(atLeastOne(["community_participants", "community_events", "cultural_activities", "observation"]), "at least one indicator is required"),
  environmental_reading: z
    .object({
      report_date: isoDate, destination: slug.optional(),
      waste_kg: qty.optional(), waste_recycled_kg: qty.optional(), waste_collection_compliance: z.number().min(0).max(100).optional(),
      water_m3: qty.optional(), electricity_kwh: qty.optional(), water_quality: z.enum(["good", "fair", "poor"]).optional(),
      cleanliness_score: z.number().min(1).max(5).optional(), observation: text(2000).optional(),
    })
    .strict()
    .refine((o) => o.waste_recycled_kg === undefined || o.waste_kg === undefined || o.waste_recycled_kg <= o.waste_kg,
      "waste_recycled_kg cannot exceed waste_kg")
    .refine(atLeastOne(["waste_kg", "waste_recycled_kg", "waste_collection_compliance", "water_m3", "electricity_kwh", "water_quality", "cleanliness_score", "observation"]),
      "at least one indicator is required"),
};
export type EventType = keyof typeof EVENT_SCHEMAS;

export const EnvelopeSchema = z
  .object({
    event_id: z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/, "event_id must be 1-120 chars: letters, digits, . _ : -"),
    event_type: z.enum(Object.keys(EVENT_SCHEMAS) as [EventType, ...EventType[]]),
    occurred_at: z.string().datetime({ offset: true }).optional(),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

export const EVENT_TABLE: Record<EventType, string> = {
  tourist_arrivals: "tourist_arrivals",
  economic_activity: "economic_records",
  visitor_feedback: "social_records",
  community_activity: "social_records",
  environmental_reading: "environmental_records",
};

export function zodMessage(e: z.ZodError): string {
  return e.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
    .join("; ");
}
