import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, addMonths, todayManila, truncate } from "@/lib/period";
import { toNum } from "@/lib/format";
import type { SeriesPoint } from "./forecast";

export const FORECAST_METRICS = {
  arrivals_total: { label: "Total tourist arrivals", format: "number" as const, rpc: "fn_arrival_series", col: "total_count" },
  arrivals_local: { label: "Local tourist arrivals", format: "number" as const, rpc: "fn_arrival_series", col: "local_count" },
  arrivals_foreign: { label: "Foreign tourist arrivals", format: "number" as const, rpc: "fn_arrival_series", col: "foreign_count" },
  tourism_revenue: { label: "Tourism revenue (₱)", format: "peso" as const, rpc: "fn_economic_series", col: "tourism_revenue" },
  visitor_spending: { label: "Visitor spending (₱)", format: "peso" as const, rpc: "fn_economic_series", col: "visitor_spending" },
  waste_kg: { label: "Waste generated (kg)", format: "kg" as const, rpc: "fn_environment_series", col: "waste_kg" },
};
export type ForecastMetric = keyof typeof FORECAST_METRICS;

/** Complete calendar months only (the current, unfinished month is excluded). */
export async function loadMonthlySeries(
  supabase: SupabaseClient,
  metric: ForecastMetric,
  months = 60,
): Promise<{ series: SeriesPoint[]; error: string | null; start: string; end: string }> {
  const thisMonth = truncate(todayManila(), "month");
  const end = addDays(thisMonth, -1);
  const start = addMonths(thisMonth, -months);
  const m = FORECAST_METRICS[metric];
  const { data, error } = await supabase.rpc(m.rpc, { p_start: start, p_end: end, p_grain: "month" });
  const series = (data ?? [])
    .map((r: Record<string, unknown>) => ({ month: String(r.bucket).slice(0, 10), value: toNum(r[m.col]) }))
    .filter((p: { value: number | null }): p is SeriesPoint => p.value !== null);
  return { series, error: error?.message ?? null, start, end };
}
