import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { addMonths, bucketLabel, bucketRange, truncate } from "@/lib/period";

/**
 * Read-only helpers for the dashboard extras (pending badges, reporting
 * completeness, seasonality) and the destination profile page.
 * Same rules as the analytics functions: archived and rejected records
 * are left out. Every query runs under the signed-in user's RLS.
 */

type Res<T> = { data: T[] | null; error: { message: string } | null };

/** Reads every row of a query in pages of 1000 (Supabase's row cap). */
async function fetchAll<T>(make: (from: number, to: number) => PromiseLike<Res<T>>, cap = 20000): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = [];
  const PAGE = 1000;
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) return { rows, error: error.message };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { rows, error: null };
}

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/* ------------------------------------------------------------------ */
/* Pending verification counts (sidebar badges)                        */
/* ------------------------------------------------------------------ */

const PENDING_TABLES = [
  { table: "tourist_arrivals", href: "/data/arrivals" },
  { table: "economic_records", href: "/data/economic" },
  { table: "social_records", href: "/data/social" },
  { table: "environmental_records", href: "/data/environmental" },
  { table: "governance_indicators", href: "/data/governance-indicators" },
] as const;

/** Pending records per sidebar link; "/governance" holds the total.
 *  Never throws: on any error the badges are simply not shown. */
export const getPendingCounts = cache(async (): Promise<Record<string, number>> => {
  try {
    const supabase = await createClient();
    const results = await Promise.all(
      PENDING_TABLES.map((t) =>
        supabase.from(t.table).select("id", { count: "exact", head: true })
          .eq("verification_status", "pending").is("archived_at", null),
      ),
    );
    const out: Record<string, number> = {};
    let total = 0;
    results.forEach((r, i) => {
      if (r.error || r.count == null) return;
      out[PENDING_TABLES[i].href] = r.count;
      total += r.count;
    });
    out["/governance"] = total;
    return out;
  } catch {
    return {};
  }
});

/* ------------------------------------------------------------------ */
/* Arrivals overview: reporting completeness + seasonality heatmap     */
/* ------------------------------------------------------------------ */

export type CompletenessRow = {
  id: string;
  name: string;
  category: string;
  reportsThisMonth: number;
  /** Latest reporting date within the last 12 months, or null */
  lastReport: string | null;
};

export type HeatmapRow = { id: string; name: string; values: number[]; total: number };

export type ArrivalOverview = {
  monthStart: string;
  monthLabel: string;
  /** Bucket starts, oldest first (12 months, the last one is the current month) */
  months: string[];
  monthLabels: string[];
  completeness: CompletenessRow[];
  heatmap: HeatmapRow[];
  heatmapMax: number;
  monthTotals: number[];
  error: string | null;
};

type ArrivalLite = { destination_id: string; report_date: string; total_count: number | null };

/** One query feeds both the completeness panel and the heatmap. */
export const getArrivalOverview = cache(async (today: string): Promise<ArrivalOverview> => {
  const supabase = await createClient();
  const monthStart = truncate(today, "month");
  const from = addMonths(monthStart, -11);
  const months = bucketRange(from, monthStart, "month");

  const [dest, arr] = await Promise.all([
    supabase.from("destinations").select("id, name, category").is("archived_at", null).order("name"),
    fetchAll<ArrivalLite>((a, b) =>
      supabase.from("tourist_arrivals").select("destination_id, report_date, total_count")
        .is("archived_at", null).neq("verification_status", "rejected")
        .gte("report_date", from).lte("report_date", today)
        .order("report_date").order("id").range(a, b),
    ),
  ]);

  const destinations = (dest.data ?? []) as { id: string; name: string; category: string }[];
  const index = new Map(months.map((m, i) => [m, i]));
  const grid = new Map<string, number[]>();
  const thisMonth = new Map<string, number>();
  const last = new Map<string, string>();

  for (const r of arr.rows) {
    const i = index.get(truncate(r.report_date, "month"));
    if (i === undefined) continue;
    const row = grid.get(r.destination_id) ?? new Array(months.length).fill(0);
    row[i] += n(r.total_count) ?? 0;
    grid.set(r.destination_id, row);
    if (r.report_date >= monthStart) thisMonth.set(r.destination_id, (thisMonth.get(r.destination_id) ?? 0) + 1);
    const prev = last.get(r.destination_id);
    if (!prev || r.report_date > prev) last.set(r.destination_id, r.report_date);
  }

  const completeness = destinations
    .map((d) => ({ id: d.id, name: d.name, category: d.category, reportsThisMonth: thisMonth.get(d.id) ?? 0, lastReport: last.get(d.id) ?? null }))
    // Destinations that have not reported come first
    .sort((a, b) => (a.reportsThisMonth > 0 ? 1 : 0) - (b.reportsThisMonth > 0 ? 1 : 0) || a.name.localeCompare(b.name));

  const heatmap = destinations
    .map((d) => {
      const values = grid.get(d.id) ?? new Array(months.length).fill(0);
      return { id: d.id, name: d.name, values, total: values.reduce((s, v) => s + v, 0) };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  return {
    monthStart,
    monthLabel: new Date(monthStart + "T00:00:00Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
    months,
    monthLabels: months.map((m) => bucketLabel(m, "month")),
    completeness,
    heatmap,
    heatmapMax: Math.max(0, ...heatmap.flatMap((h) => h.values)),
    monthTotals: months.map((_, i) => heatmap.reduce((s, h) => s + h.values[i], 0)),
    error: dest.error?.message ?? arr.error,
  };
});

/* ------------------------------------------------------------------ */
/* Destination profile                                                 */
/* ------------------------------------------------------------------ */

export type DestinationInfo = {
  id: string;
  name: string;
  category: string;
  barangay: string | null;
  daily_capacity: number | null;
  description: string | null;
  archived_at: string | null;
};

export type ProfileMonth = {
  label: string;
  local: number;
  foreign: number;
  total: number;
  spending: number | null;
  revenue: number | null;
  waste: number | null;
  recycled: number | null;
  satisfaction: number | null;
};

export type DestinationProfile = {
  destination: DestinationInfo;
  from: string;
  to: string;
  rows: ProfileMonth[];
  totals: {
    local: number;
    foreign: number;
    total: number;
    arrivalRecords: number;
    daysReported: number;
    peakDay: { date: string; total: number } | null;
    avgDaily: number | null;
    spending: number | null;
    revenue: number | null;
    satisfaction: number | null;
    respondents: number;
    participants: number | null;
    waste: number | null;
    recycled: number | null;
    cleanliness: number | null;
  };
  recent: { id: string; report_date: string; local_count: number; foreign_count: number; total_count: number; verification_status: string }[];
  errors: string[];
};

export async function getDestinationProfile(id: string, today: string): Promise<DestinationProfile | null> {
  const supabase = await createClient();
  const monthStart = truncate(today, "month");
  const from = addMonths(monthStart, -11);
  const months = bucketRange(from, monthStart, "month");

  const { data: destination, error: dErr } = await supabase
    .from("destinations")
    .select("id, name, category, barangay, daily_capacity, description, archived_at")
    .eq("id", id)
    .maybeSingle();
  if (dErr || !destination) return null;

  type A = { report_date: string; local_count: number; foreign_count: number; total_count: number };
  type E = { period_start: string; visitor_spending: number | null; tourism_revenue: number | null };
  type S = { report_date: string; satisfaction_rating: number | null; respondents: number | null; community_participants: number | null };
  type V = { report_date: string; waste_kg: number | null; waste_recycled_kg: number | null; cleanliness_score: number | null };

  const [arr, eco, soc, env, recent] = await Promise.all([
    fetchAll<A>((a, b) => supabase.from("tourist_arrivals").select("report_date, local_count, foreign_count, total_count")
      .eq("destination_id", id).is("archived_at", null).neq("verification_status", "rejected")
      .gte("report_date", from).lte("report_date", today).order("report_date").order("id").range(a, b)),
    fetchAll<E>((a, b) => supabase.from("economic_records").select("period_start, visitor_spending, tourism_revenue")
      .eq("destination_id", id).is("archived_at", null).neq("verification_status", "rejected")
      .gte("period_start", from).lte("period_start", today).order("period_start").order("id").range(a, b)),
    fetchAll<S>((a, b) => supabase.from("social_records").select("report_date, satisfaction_rating, respondents, community_participants")
      .eq("destination_id", id).is("archived_at", null).neq("verification_status", "rejected")
      .gte("report_date", from).lte("report_date", today).order("report_date").order("id").range(a, b)),
    fetchAll<V>((a, b) => supabase.from("environmental_records").select("report_date, waste_kg, waste_recycled_kg, cleanliness_score")
      .eq("destination_id", id).is("archived_at", null).neq("verification_status", "rejected")
      .gte("report_date", from).lte("report_date", today).order("report_date").order("id").range(a, b)),
    supabase.from("tourist_arrivals")
      .select("id, report_date, local_count, foreign_count, total_count, verification_status")
      .eq("destination_id", id).is("archived_at", null)
      .order("report_date", { ascending: false }).order("created_at", { ascending: false }).limit(8),
  ]);

  const idx = new Map(months.map((m, i) => [m, i]));
  const rows: ProfileMonth[] = months.map((m) => ({
    label: bucketLabel(m, "month"), local: 0, foreign: 0, total: 0,
    spending: null, revenue: null, waste: null, recycled: null, satisfaction: null,
  }));
  const add = (cur: number | null, v: number | null) => (v === null ? cur : (cur ?? 0) + v);

  // Arrivals
  const perDay = new Map<string, number>();
  let local = 0, foreign = 0;
  for (const r of arr.rows) {
    const i = idx.get(truncate(r.report_date, "month"));
    const l = n(r.local_count) ?? 0, f = n(r.foreign_count) ?? 0;
    local += l; foreign += f;
    perDay.set(r.report_date, (perDay.get(r.report_date) ?? 0) + l + f);
    if (i === undefined) continue;
    rows[i].local += l; rows[i].foreign += f; rows[i].total += l + f;
  }
  let peakDay: { date: string; total: number } | null = null;
  for (const [date, total] of perDay) if (!peakDay || total > peakDay.total) peakDay = { date, total };

  // Economic
  let spending: number | null = null, revenue: number | null = null;
  for (const r of eco.rows) {
    const i = idx.get(truncate(r.period_start, "month"));
    const s = n(r.visitor_spending), v = n(r.tourism_revenue);
    spending = add(spending, s); revenue = add(revenue, v);
    if (i === undefined) continue;
    rows[i].spending = add(rows[i].spending, s);
    rows[i].revenue = add(rows[i].revenue, v);
  }

  // Social: satisfaction weighted by respondents
  const satAcc = months.map(() => ({ sum: 0, w: 0 }));
  let satSum = 0, satW = 0, respondents = 0, participants: number | null = null;
  for (const r of soc.rows) {
    const i = idx.get(truncate(r.report_date, "month"));
    const rating = n(r.satisfaction_rating), w = n(r.respondents) ?? 0;
    respondents += w;
    participants = add(participants, n(r.community_participants));
    if (rating === null || w <= 0) continue;
    satSum += rating * w; satW += w;
    if (i !== undefined) { satAcc[i].sum += rating * w; satAcc[i].w += w; }
  }
  satAcc.forEach((a, i) => { rows[i].satisfaction = a.w > 0 ? Math.round((a.sum / a.w) * 100) / 100 : null; });

  // Environmental
  let waste: number | null = null, recycled: number | null = null, cleanSum = 0, cleanN = 0;
  for (const r of env.rows) {
    const i = idx.get(truncate(r.report_date, "month"));
    const w = n(r.waste_kg), rc = n(r.waste_recycled_kg), c = n(r.cleanliness_score);
    waste = add(waste, w); recycled = add(recycled, rc);
    if (c !== null) { cleanSum += c; cleanN++; }
    if (i === undefined) continue;
    rows[i].waste = add(rows[i].waste, w);
    rows[i].recycled = add(rows[i].recycled, rc);
  }

  const errors = [arr.error, eco.error, soc.error, env.error, recent.error?.message ?? null].filter((e): e is string => Boolean(e));

  return {
    destination: destination as DestinationInfo,
    from,
    to: today,
    rows,
    totals: {
      local, foreign, total: local + foreign,
      arrivalRecords: arr.rows.length,
      daysReported: perDay.size,
      peakDay,
      avgDaily: perDay.size > 0 ? (local + foreign) / perDay.size : null,
      spending, revenue,
      satisfaction: satW > 0 ? satSum / satW : null,
      respondents, participants,
      waste, recycled,
      cleanliness: cleanN > 0 ? cleanSum / cleanN : null,
    },
    recent: ((recent.data ?? []) as DestinationProfile["recent"]),
    errors,
  };
}
