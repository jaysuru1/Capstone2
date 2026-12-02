/**
 * Statistical summaries and composite indices computed from aggregated
 * data. Pure functions — no database access — so they are easy to test
 * and are shared by the dashboard, reports and the AI input builder.
 *
 * Composite indices (0–100) are transparent, documented formulas. They are
 * decision-support indicators, not official performance ratings.
 */
import type { AnalyticsData } from "./queries";

export type Snapshot = {
  arrivals: { total: number; local: number; foreign: number; foreignShare: number | null; verifiedShare: number | null; records: number };
  economic: {
    spending: number | null; revenue: number | null; revenueDocumented: number | null; revenueEstimated: number | null;
    revenueVerified: number | null; jobsDirect: number | null; jobsIndirect: number | null; jobsTotal: number | null;
    activeEstablishments: number | null; newEstablishments: number | null; records: number; documentedRecords: number;
    spendingPerVisitor: number | null;
  };
  social: { satisfaction: number | null; respondents: number; participants: number | null; events: number | null; cultural: number | null; records: number; feedbackEntries: number };
  environment: {
    waste: number | null; recycled: number | null; recyclingRate: number | null; wastePerVisitor: number | null;
    water: number | null; electricity: number | null; compliance: number | null; cleanliness: number | null;
    waterTests: number; waterGoodShare: number | null; records: number;
  };
  governance: {
    totalRecords: number; verified: number; pending: number; rejected: number; verificationRate: number | null;
    complianceAssessed: number; complianceRate: number | null; imports: Record<string, number>;
  };
  demoRecords: number;
  indices: { economic: number | null; social: number | null; environmental: number | null; governance: number | null; overall: number | null };
};

const sum = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const lastNonNull = <T,>(xs: (T | null)[]) => {
  for (let i = xs.length - 1; i >= 0; i--) if (xs[i] !== null) return xs[i];
  return null;
};
export const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
export const round = (v: number | null, digits = 1) => (v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits);

/** Percentage change, or null when the base is missing or zero. */
export function pctChange(curr: number | null, prev: number | null): number | null {
  if (curr === null || prev === null || prev === 0) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

export function summarize(d: AnalyticsData, prevRevenue: number | null = null): Snapshot {
  const A = d.arrivals;
  const total = A.reduce((s, r) => s + r.total, 0);
  const local = A.reduce((s, r) => s + r.local, 0);
  const foreign = A.reduce((s, r) => s + r.foreign, 0);
  const verifiedTotal = A.reduce((s, r) => s + r.verifiedTotal, 0);
  const arrRecords = A.reduce((s, r) => s + r.records, 0);

  const E = d.economic;
  const revenue = sum(E.map((r) => r.revenue));
  const spending = sum(E.map((r) => r.spending));
  const jobsDirect = lastNonNull(E.map((r) => r.jobsDirect));
  const jobsIndirect = lastNonNull(E.map((r) => r.jobsIndirect));

  const S = d.social;
  const respondents = S.reduce((s, r) => s + r.respondents, 0);
  const satWeighted = S.reduce((s, r) => s + (r.satisfaction ?? 0) * r.respondents, 0);

  const V = d.env;
  const waste = sum(V.map((r) => r.waste));
  const recycled = sum(V.map((r) => r.recycled));
  const waterGood = V.reduce((s, r) => s + r.waterGood, 0);
  const waterTests = V.reduce((s, r) => s + r.waterGood + r.waterFair + r.waterPoor, 0);
  const cleanliness = avg(V.map((r) => r.cleanliness));
  const compliance = avg(V.map((r) => r.compliance));

  const G = d.governance;
  const gCount = (st: string) => G.filter((r) => r.status === st).reduce((s, r) => s + r.count, 0);
  const verified = gCount("verified");
  const pending = gCount("pending");
  const rejected = gCount("rejected");
  const totalRecords = verified + pending + rejected;
  const C = d.compliance;
  const assessed = (C.compliant ?? 0) + (C.partially_compliant ?? 0) + (C.non_compliant ?? 0);

  const recyclingRate = waste && recycled !== null ? recycled / waste : null;
  const satisfaction = respondents ? satWeighted / respondents : null;
  const verificationRate = totalRecords ? verified / totalRecords : null;
  const complianceRate = assessed ? ((C.compliant ?? 0) + 0.5 * (C.partially_compliant ?? 0)) / assessed : null;

  // ---- composite indices ----
  const revenueGrowth = pctChange(revenue, prevRevenue);
  const economicIndex = revenueGrowth === null ? null : clamp(50 + revenueGrowth / 2);
  const socialIndex = satisfaction === null ? null : clamp(((satisfaction - 1) / 4) * 100);
  const environmentalIndex = avg([
    recyclingRate === null ? null : clamp((recyclingRate / 0.5) * 100), // 50% diversion = full marks
    cleanliness === null ? null : clamp(((cleanliness - 1) / 4) * 100),
    compliance,
    waterTests ? (waterGood / waterTests) * 100 : null,
  ]);
  const governanceIndex = avg([
    verificationRate === null ? null : verificationRate * 100,
    complianceRate === null ? null : complianceRate * 100,
  ]);
  const overall = avg([economicIndex, socialIndex, environmentalIndex, governanceIndex]);

  const demoRecords =
    A.reduce((s, r) => s + r.demoRecords, 0) + E.reduce((s, r) => s + r.demoRecords, 0) +
    S.reduce((s, r) => s + r.demoRecords, 0) + V.reduce((s, r) => s + r.demoRecords, 0);

  return {
    arrivals: {
      total, local, foreign,
      foreignShare: total ? foreign / total : null,
      verifiedShare: total ? verifiedTotal / total : null,
      records: arrRecords,
    },
    economic: {
      spending, revenue,
      revenueDocumented: sum(E.map((r) => r.revenueDocumented)),
      revenueEstimated: sum(E.map((r) => r.revenueEstimated)),
      revenueVerified: sum(E.map((r) => r.revenueVerified)),
      jobsDirect, jobsIndirect,
      jobsTotal: jobsDirect === null && jobsIndirect === null ? null : (jobsDirect ?? 0) + (jobsIndirect ?? 0),
      activeEstablishments: lastNonNull(E.map((r) => r.activeEstablishments)),
      newEstablishments: sum(E.map((r) => r.newEstablishments)),
      records: E.reduce((s, r) => s + r.records, 0),
      documentedRecords: E.reduce((s, r) => s + r.documentedRecords, 0),
      spendingPerVisitor: spending !== null && total ? spending / total : null,
    },
    social: {
      satisfaction, respondents,
      participants: sum(S.map((r) => r.participants)),
      events: sum(S.map((r) => r.events)),
      cultural: sum(S.map((r) => r.cultural)),
      records: S.reduce((s, r) => s + r.records, 0),
      feedbackEntries: S.reduce((s, r) => s + r.feedbackEntries, 0),
    },
    environment: {
      waste, recycled, recyclingRate,
      wastePerVisitor: waste !== null && total ? waste / total : null,
      water: sum(V.map((r) => r.water)),
      electricity: sum(V.map((r) => r.electricity)),
      compliance, cleanliness, waterTests,
      waterGoodShare: waterTests ? waterGood / waterTests : null,
      records: V.reduce((s, r) => s + r.records, 0),
    },
    governance: {
      totalRecords, verified, pending, rejected, verificationRate,
      complianceAssessed: assessed, complianceRate, imports: d.imports,
    },
    demoRecords,
    indices: {
      economic: round(economicIndex),
      social: round(socialIndex),
      environmental: round(environmentalIndex),
      governance: round(governanceIndex),
      overall: round(overall),
    },
  };
}

export const INDEX_METHODOLOGY = [
  { name: "Economic index", formula: "50 + ½ × % change in tourism revenue vs. the previous equal-length period (0–100). 50 = no change." },
  { name: "Social index", formula: "Respondent-weighted visitor satisfaction rescaled from 1–5 to 0–100." },
  { name: "Environmental (sustainability) index", formula: "Average of available: waste diversion rate (50% = 100), cleanliness score (1–5 → 0–100), waste-collection compliance %, share of 'good' water-quality results." },
  { name: "Governance index", formula: "Average of: share of records verified, and governance indicator compliance (compliant = 1, partial = ½)." },
  { name: "Overall tourism performance", formula: "Average of the available dimension indices. Missing dimensions are excluded, never assumed." },
];
