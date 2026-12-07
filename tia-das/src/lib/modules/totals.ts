/** Totals row shared by the record lists and the CSV export.
 *  Counts, pesos, jobs and kilograms are summed; 1–5 ratings are averaged,
 *  because adding ratings up gives a meaningless number. Governance
 *  indicators use different units,
 *  so they get no totals. */
export type TotalSpec = { agg: "sum" | "avg"; weight?: string };

export const TOTALS: Partial<Record<string, Record<string, TotalSpec>>> = {
  arrivals: { local_count: { agg: "sum" }, foreign_count: { agg: "sum" }, total_count: { agg: "sum" } },
  economic: { visitor_spending: { agg: "sum" }, tourism_revenue: { agg: "sum" }, jobs_direct: { agg: "sum" } },
  social: {
    satisfaction_rating: { agg: "avg", weight: "respondents" },
    respondents: { agg: "sum" },
    community_participants: { agg: "sum" },
  },
  environmental: { waste_kg: { agg: "sum" }, waste_recycled_kg: { agg: "sum" }, cleanliness_score: { agg: "avg" } },
};

export type TotalsAccumulator = {
  spec: Record<string, TotalSpec>;
  /** Columns that must be selected to compute the totals */
  columns: string[];
  add(row: Record<string, unknown>): void;
  result(): Record<string, number | null>;
};

/** Returns null for modules without a totals row. */
export function createTotals(moduleKey: string): TotalsAccumulator | null {
  const spec = TOTALS[moduleKey];
  if (!spec) return null;
  const specs = Object.entries(spec);
  const acc: Record<string, { sum: number; w: number }> = Object.fromEntries(specs.map(([k]) => [k, { sum: 0, w: 0 }]));
  return {
    spec,
    columns: [...new Set(specs.flatMap(([k, s]) => (s.weight ? [k, s.weight] : [k])))],
    add(row) {
      for (const [k, s] of specs) {
        const v = row[k];
        if (v === null || v === undefined || v === "") continue;
        const x = Number(v);
        if (!Number.isFinite(x)) continue;
        const w = s.agg === "avg" && s.weight ? Number(row[s.weight]) || 0 : 1;
        if (w <= 0) continue;
        acc[k].sum += x * w;
        acc[k].w += w;
      }
    },
    result() {
      return Object.fromEntries(
        specs.map(([k, s]) => [k, s.agg === "sum" ? acc[k].sum : acc[k].w > 0 ? acc[k].sum / acc[k].w : null]),
      );
    },
  };
}

/** Plain number for a CSV cell: sums to 2 decimals, averages to 2 decimals. */
export function totalForCsv(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "";
  return String(Math.round(v * 100) / 100);
}
