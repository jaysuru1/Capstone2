import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Period } from "@/lib/period";
import { loadAnalytics, type AnalyticsData } from "./queries";
import { summarize, type Snapshot } from "./metrics";
import { buildInsights, type Insight } from "./insights";
import { buildChartRows } from "./chartData";

export type PeriodAnalytics = {
  current: AnalyticsData;
  previous: AnalyticsData;
  snap: Snapshot;
  prevSnap: Snapshot;
  insights: Insight[];
  rows: ReturnType<typeof buildChartRows>;
};

/** Everything the dashboard, AI module and reports need for one period. */
export async function getPeriodAnalytics(p: Period): Promise<PeriodAnalytics> {
  const supabase = await createClient();
  const [current, previous] = await Promise.all([
    loadAnalytics(supabase, p.start, p.end, p.grain),
    loadAnalytics(supabase, p.prevStart, p.prevEnd, p.grain),
  ]);
  const prevSnap = summarize(previous, null);
  const snap = summarize(current, prevSnap.economic.revenue);
  return { current, previous, snap, prevSnap, insights: buildInsights(snap, prevSnap, current), rows: buildChartRows(current) };
}
