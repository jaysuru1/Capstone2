import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Grain } from "@/lib/period";
import { toNum } from "@/lib/format";

export type ArrivalBucket = {
  bucket: string; local: number; foreign: number; total: number; verifiedTotal: number;
  records: number; verifiedRecords: number; pendingRecords: number; demoRecords: number;
};
export type EconomicBucket = {
  bucket: string; spending: number | null; revenue: number | null; revenueDocumented: number | null;
  revenueEstimated: number | null; revenueVerified: number | null; jobsDirect: number | null; jobsIndirect: number | null;
  activeEstablishments: number | null; newEstablishments: number | null; records: number; verifiedRecords: number;
  documentedRecords: number; demoRecords: number;
};
export type SocialBucket = {
  bucket: string; satisfaction: number | null; respondents: number; participants: number | null;
  events: number | null; cultural: number | null; feedbackEntries: number; records: number;
  verifiedRecords: number; demoRecords: number;
};
export type EnvBucket = {
  bucket: string; water: number | null; electricity: number | null; waste: number | null; recycled: number | null;
  compliance: number | null; cleanliness: number | null; waterGood: number; waterFair: number; waterPoor: number;
  records: number; verifiedRecords: number; demoRecords: number;
};
export type DestinationRow = {
  id: string; name: string; category: string; capacity: number | null; total: number; local: number; foreign: number;
  daysReported: number; avgDaily: number | null; peakDaily: number | null; pressure: number | null;
};
export type GovernanceRow = { table: string; status: string; count: number; demo: number };
export type CoverageRow = { month: string; records: number; destinations: number };

export type AnalyticsData = {
  start: string; end: string; grain: Grain;
  arrivals: ArrivalBucket[]; economic: EconomicBucket[]; social: SocialBucket[]; env: EnvBucket[];
  destinations: DestinationRow[]; governance: GovernanceRow[];
  compliance: Record<string, number>; imports: Record<string, number>; coverage: CoverageRow[];
  errors: string[];
};

const n0 = (v: unknown) => toNum(v) ?? 0;
const d = (v: unknown) => String(v).slice(0, 10);

/** Loads every aggregate needed for analytics in parallel (RLS applies). */
export async function loadAnalytics(supabase: SupabaseClient, start: string, end: string, grain: Grain): Promise<AnalyticsData> {
  const args = { p_start: start, p_end: end, p_grain: grain };
  const range = { p_start: start, p_end: end };
  const [a, e, s, v, dst, g, c, im, cov] = await Promise.all([
    supabase.rpc("fn_arrival_series", args),
    supabase.rpc("fn_economic_series", args),
    supabase.rpc("fn_social_series", args),
    supabase.rpc("fn_environment_series", args),
    supabase.rpc("fn_destination_summary", range),
    supabase.rpc("fn_governance_summary", range),
    supabase.rpc("fn_compliance_summary", range),
    supabase.rpc("fn_import_summary", range),
    supabase.rpc("fn_arrival_coverage", range),
  ]);
  const errors = [a, e, s, v, dst, g, c, im, cov].filter((r) => r.error).map((r) => r.error!.message);

  return {
    start, end, grain, errors,
    arrivals: (a.data ?? []).map((r: Record<string, unknown>) => ({
      bucket: d(r.bucket), local: n0(r.local_count), foreign: n0(r.foreign_count), total: n0(r.total_count),
      verifiedTotal: n0(r.verified_total), records: n0(r.record_count), verifiedRecords: n0(r.verified_records),
      pendingRecords: n0(r.pending_records), demoRecords: n0(r.demo_records),
    })),
    economic: (e.data ?? []).map((r: Record<string, unknown>) => ({
      bucket: d(r.bucket), spending: toNum(r.visitor_spending), revenue: toNum(r.tourism_revenue),
      revenueDocumented: toNum(r.revenue_documented), revenueEstimated: toNum(r.revenue_estimated),
      revenueVerified: toNum(r.revenue_verified), jobsDirect: toNum(r.jobs_direct), jobsIndirect: toNum(r.jobs_indirect),
      activeEstablishments: toNum(r.active_establishments), newEstablishments: toNum(r.new_establishments),
      records: n0(r.record_count), verifiedRecords: n0(r.verified_records), documentedRecords: n0(r.documented_records),
      demoRecords: n0(r.demo_records),
    })),
    social: (s.data ?? []).map((r: Record<string, unknown>) => ({
      bucket: d(r.bucket), satisfaction: toNum(r.satisfaction), respondents: n0(r.respondents),
      participants: toNum(r.community_participants), events: toNum(r.community_events), cultural: toNum(r.cultural_activities),
      feedbackEntries: n0(r.feedback_entries), records: n0(r.record_count), verifiedRecords: n0(r.verified_records),
      demoRecords: n0(r.demo_records),
    })),
    env: (v.data ?? []).map((r: Record<string, unknown>) => ({
      bucket: d(r.bucket), water: toNum(r.water_m3), electricity: toNum(r.electricity_kwh), waste: toNum(r.waste_kg),
      recycled: toNum(r.waste_recycled_kg), compliance: toNum(r.collection_compliance), cleanliness: toNum(r.cleanliness),
      waterGood: n0(r.water_good), waterFair: n0(r.water_fair), waterPoor: n0(r.water_poor), records: n0(r.record_count),
      verifiedRecords: n0(r.verified_records), demoRecords: n0(r.demo_records),
    })),
    destinations: (dst.data ?? []).map((r: Record<string, unknown>) => ({
      id: String(r.destination_id), name: String(r.destination_name), category: String(r.category),
      capacity: toNum(r.daily_capacity), total: n0(r.total_count), local: n0(r.local_count), foreign: n0(r.foreign_count),
      daysReported: n0(r.days_reported), avgDaily: toNum(r.avg_daily), peakDaily: toNum(r.peak_daily),
      pressure: toNum(r.pressure_ratio),
    })),
    governance: (g.data ?? []).map((r: Record<string, unknown>) => ({
      table: String(r.record_table), status: String(r.verification_status), count: n0(r.record_count), demo: n0(r.demo_records),
    })),
    compliance: Object.fromEntries((c.data ?? []).map((r: Record<string, unknown>) => [String(r.compliance_status), n0(r.record_count)])),
    imports: Object.fromEntries((im.data ?? []).map((r: Record<string, unknown>) => [String(r.status), n0(r.record_count)])),
    coverage: (cov.data ?? []).map((r: Record<string, unknown>) => ({
      month: d(r.month), records: n0(r.record_count), destinations: n0(r.destinations_reporting),
    })),
  };
}
