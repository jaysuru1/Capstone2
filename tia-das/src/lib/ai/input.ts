import "server-only";
import type { PeriodAnalytics } from "@/lib/analytics";
import { pctChange, round } from "@/lib/analytics/metrics";
import { bucketLabel, type Period } from "@/lib/period";

/**
 * Builds the ONLY payload sent to the AI service: aggregated, non-identifiable
 * statistics. No record IDs, user names, emails, free-text feedback or notes
 * are included. Destination names are public place names.
 */
export function buildAiInput(p: Period, a: PeriodAnalytics) {
  const { snap: s, prevSnap: ps, current } = a;
  const r1 = (v: number | null) => round(v, 1);
  const r2 = (v: number | null) => round(v, 2);
  const share = (v: number | null) => (v === null ? null : round(v * 100, 1));

  return {
    context: {
      municipality: "Daet, Camarines Norte, Philippines",
      system: "TIA-DAS (Subsystem 10 of CONNECT-DAET.ph)",
      period: { start: p.start, end: p.end, granularity: p.grain },
      comparison_period: { start: p.prevStart, end: p.prevEnd },
      currency: "PHP",
      contains_demonstration_data: s.demoRecords > 0,
      demonstration_records: s.demoRecords,
    },
    arrivals: {
      total: s.arrivals.total, local: s.arrivals.local, foreign: s.arrivals.foreign,
      previous_total: ps.arrivals.total, change_pct: r1(pctChange(s.arrivals.total, ps.arrivals.total || null)),
      foreign_share_pct: share(s.arrivals.foreignShare), share_from_verified_records_pct: share(s.arrivals.verifiedShare),
      records: s.arrivals.records,
    },
    economic: {
      visitor_spending: r1(s.economic.spending), tourism_revenue: r1(s.economic.revenue),
      revenue_documented: r1(s.economic.revenueDocumented), revenue_estimated: r1(s.economic.revenueEstimated),
      revenue_from_verified_records: r1(s.economic.revenueVerified),
      previous_revenue: r1(ps.economic.revenue), revenue_change_pct: r1(pctChange(s.economic.revenue, ps.economic.revenue)),
      spending_per_visitor: r1(s.economic.spendingPerVisitor),
      previous_spending_per_visitor: r1(ps.economic.spendingPerVisitor),
      jobs_direct_latest: s.economic.jobsDirect, jobs_indirect_latest: s.economic.jobsIndirect,
      previous_jobs_total: ps.economic.jobsTotal,
      active_establishments_latest: s.economic.activeEstablishments, new_establishments: s.economic.newEstablishments,
      records: s.economic.records, documented_records: s.economic.documentedRecords,
    },
    social: {
      satisfaction_weighted_1_to_5: r2(s.social.satisfaction), previous_satisfaction: r2(ps.social.satisfaction),
      respondents: s.social.respondents, community_participants: s.social.participants,
      community_events: s.social.events, cultural_preservation_activities: s.social.cultural, records: s.social.records,
    },
    environmental: {
      waste_kg: r1(s.environment.waste), recycled_kg: r1(s.environment.recycled),
      diversion_rate_pct: share(s.environment.recyclingRate), previous_diversion_rate_pct: share(ps.environment.recyclingRate),
      waste_kg_per_visitor: r2(s.environment.wastePerVisitor), previous_waste_kg_per_visitor: r2(ps.environment.wastePerVisitor),
      water_m3: r1(s.environment.water), electricity_kwh: r1(s.environment.electricity),
      collection_compliance_pct: r1(s.environment.compliance), cleanliness_1_to_5: r2(s.environment.cleanliness),
      water_quality_tests: s.environment.waterTests, water_quality_good_pct: share(s.environment.waterGoodShare),
      poor_water_results: current.env.reduce((t, r) => t + r.waterPoor, 0),
      records: s.environment.records,
    },
    governance: {
      records_total: s.governance.totalRecords, verified: s.governance.verified, pending: s.governance.pending,
      rejected: s.governance.rejected, verification_rate_pct: share(s.governance.verificationRate),
      indicators_assessed: s.governance.complianceAssessed, indicator_compliance_pct: share(s.governance.complianceRate),
      non_compliant_indicators: current.compliance.non_compliant ?? 0, subsystem_imports: s.governance.imports,
    },
    composite_indices_0_100: { current: s.indices, previous: ps.indices },
    destinations: current.destinations.map((d) => ({
      name: d.name, category: d.category, arrivals: d.total, foreign: d.foreign, days_reported: d.daysReported,
      avg_daily: d.avgDaily, peak_daily: d.peakDaily, assessed_daily_capacity: d.capacity,
      pressure_ratio: d.pressure,
    })),
    trend: a.rows.slice(-36).map((r) => ({
      period: bucketLabel(String(r.bucket), p.grain), arrivals: r.arrivals, revenue: r.revenue,
      satisfaction: r.satisfaction, waste_kg: r.waste, diversion_rate_pct: r.recyclingRate,
    })),
    data_completeness: {
      months_without_arrival_records: current.coverage.filter((c) => c.records === 0).map((c) => c.month.slice(0, 7)),
      destinations_without_capacity: current.destinations.filter((d) => d.capacity === null).map((d) => d.name),
      missing_modules: [
        s.arrivals.records === 0 && "arrivals",
        s.economic.records === 0 && "economic",
        s.social.records === 0 && "social",
        s.environment.records === 0 && "environmental",
        s.governance.complianceAssessed === 0 && "governance indicators",
      ].filter(Boolean),
    },
    rule_based_findings: a.insights.map((i) => ({ severity: i.severity, category: i.category, finding: i.title })),
  };
}

export type AiInput = ReturnType<typeof buildAiInput>;
