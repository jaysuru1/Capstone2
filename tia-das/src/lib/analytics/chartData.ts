import type { AnalyticsData } from "./queries";
import { bucketLabel, bucketRange } from "@/lib/period";

type Row = Record<string, string | number | null>;
const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

/** Builds gap-free chart rows (one per bucket) from aggregated series. */
export function buildChartRows(d: AnalyticsData): Row[] {
  const buckets = bucketRange(d.start, d.end, d.grain);
  const A = new Map(d.arrivals.map((r) => [r.bucket, r]));
  const E = new Map(d.economic.map((r) => [r.bucket, r]));
  const S = new Map(d.social.map((r) => [r.bucket, r]));
  const V = new Map(d.env.map((r) => [r.bucket, r]));
  return buckets.map((b) => {
    const a = A.get(b);
    const e = E.get(b);
    const s = S.get(b);
    const v = V.get(b);
    const recycleRate = v?.waste ? ((v.recycled ?? 0) / v.waste) * 100 : null;
    return {
      bucket: b,
      label: bucketLabel(b, d.grain),
      arrivals: a ? a.total : null,
      local: a ? a.local : null,
      foreign: a ? a.foreign : null,
      revenue: e?.revenue ?? null,
      revenueDocumented: e?.revenueDocumented ?? null,
      revenueEstimated: e?.revenueEstimated ?? null,
      spending: e?.spending ?? null,
      jobsDirect: e?.jobsDirect ?? null,
      jobsIndirect: e?.jobsIndirect ?? null,
      satisfaction: s?.satisfaction ?? null,
      respondents: s ? s.respondents : null,
      participants: s?.participants ?? null,
      waste: v?.waste ?? null,
      recycled: v?.recycled ?? null,
      recyclingRate: r2(recycleRate),
      wastePerVisitor: v?.waste && a?.total ? r2(v.waste / a.total) : null,
      cleanliness: v?.cleanliness ?? null,
      water: v?.water ?? null,
      electricity: v?.electricity ?? null,
    };
  });
}
