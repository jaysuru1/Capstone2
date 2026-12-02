/**
 * Rule-based insights. Deterministic, explainable and always available
 * (no AI needed). Each insight states the evidence it was derived from.
 */
import type { AnalyticsData } from "./queries";
import { pctChange, type Snapshot } from "./metrics";
import { num, pct, peso } from "@/lib/format";
import { bucketLabel } from "@/lib/period";

export type Severity = "positive" | "info" | "warning" | "critical";
export type Insight = {
  id: string;
  category: "arrivals" | "economic" | "social" | "environmental" | "governance" | "data";
  severity: Severity;
  title: string;
  detail: string;
  recommendation?: string;
};

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warning: 1, positive: 2, info: 3 };

export function buildInsights(cur: Snapshot, prev: Snapshot, data: AnalyticsData): Insight[] {
  const out: Insight[] = [];
  const add = (i: Insight) => out.push(i);

  // ---------------- Arrivals ----------------
  const arrCh = pctChange(cur.arrivals.total, prev.arrivals.total || null);
  if (cur.arrivals.records === 0) {
    add({ id: "arr-missing", category: "data", severity: "warning", title: "No tourist arrival records in this period",
      detail: "Arrival-based analysis cannot be performed for the selected period.",
      recommendation: "Encode arrival reports or check whether subsystems are sending data through the ingest API." });
  } else if (arrCh !== null) {
    if (arrCh >= 10)
      add({ id: "arr-up", category: "arrivals", severity: "positive", title: `Tourist arrivals increased ${pct(arrCh)}`,
        detail: `${num(cur.arrivals.total)} arrivals vs. ${num(prev.arrivals.total)} in the previous equal-length period.`,
        recommendation: "Prepare destinations for higher demand (staffing, waste collection, crowd management) and use the momentum for promotion of less-visited sites." });
    else if (arrCh <= -10)
      add({ id: "arr-down", category: "arrivals", severity: "warning", title: `Tourist arrivals decreased ${pct(arrCh)}`,
        detail: `${num(cur.arrivals.total)} arrivals vs. ${num(prev.arrivals.total)} in the previous period. Part of this may be seasonal — compare with the same period last year before acting.`,
        recommendation: "Review event calendars and promotion, coordinate with the Events and Tourist Information subsystems, and check whether reporting from all destinations is complete." });
    else
      add({ id: "arr-stable", category: "arrivals", severity: "info", title: `Tourist arrivals are stable (${pct(arrCh)})`,
        detail: `${num(cur.arrivals.total)} arrivals vs. ${num(prev.arrivals.total)} in the previous period.` });
  }
  if (cur.arrivals.foreignShare !== null && prev.arrivals.foreignShare !== null) {
    const diff = (cur.arrivals.foreignShare - prev.arrivals.foreignShare) * 100;
    if (Math.abs(diff) >= 1.5)
      add({ id: "arr-foreign", category: "arrivals", severity: "info",
        title: `Foreign visitor share ${diff > 0 ? "rose" : "fell"} to ${(cur.arrivals.foreignShare * 100).toFixed(1)}%`,
        detail: `Previous period: ${(prev.arrivals.foreignShare * 100).toFixed(1)}%.` });
  }

  // ---------------- Destination pressure ----------------
  for (const dst of data.destinations) {
    if (dst.pressure === null) continue;
    if (dst.pressure >= 0.85)
      add({ id: `press-${dst.id}`, category: "environmental", severity: "critical", title: `High visitor pressure at ${dst.name}`,
        detail: `Average ${num(dst.avgDaily)} visitors/day = ${(dst.pressure * 100).toFixed(0)}% of the assessed daily capacity (${num(dst.capacity)}). Peak day: ${num(dst.peakDaily)}.`,
        recommendation: "Consider visitor flow management (time slots, alternative attractions), additional sanitation and waste services, and a carrying-capacity review." });
    else if (dst.pressure >= 0.7 || (dst.peakDaily !== null && dst.capacity !== null && dst.peakDaily > dst.capacity))
      add({ id: `press-${dst.id}`, category: "environmental", severity: "warning", title: `Rising visitor pressure at ${dst.name}`,
        detail: `Average ${num(dst.avgDaily)} visitors/day (${(dst.pressure * 100).toFixed(0)}% of capacity ${num(dst.capacity)}); peak day ${num(dst.peakDaily)}.`,
        recommendation: "Monitor peak days and plan extra personnel and waste collection for weekends and holidays." });
  }
  const noCap = data.destinations.filter((x) => x.capacity === null && x.total > 0);
  if (noCap.length)
    add({ id: "cap-missing", category: "data", severity: "info", title: "Carrying capacity not set for some destinations",
      detail: `Visitor pressure cannot be assessed for: ${noCap.map((x) => x.name).join(", ")}.`,
      recommendation: "Set an assessed daily capacity for each destination in Settings › Destinations." });

  // ---------------- Economic ----------------
  if (cur.economic.records === 0) {
    add({ id: "eco-missing", category: "data", severity: "warning", title: "No economic records in this period",
      detail: "Visitor spending, revenue and employment cannot be assessed.",
      recommendation: "Encode economic reports (documented or estimated) for the period." });
  } else {
    const revCh = pctChange(cur.economic.revenue, prev.economic.revenue);
    if (revCh !== null && Math.abs(revCh) >= 10)
      add({ id: "eco-rev", category: "economic", severity: revCh > 0 ? "positive" : "warning",
        title: `Tourism revenue ${revCh > 0 ? "increased" : "decreased"} ${pct(revCh)}`,
        detail: `${peso(cur.economic.revenue)} vs. ${peso(prev.economic.revenue)} in the previous period.`,
        recommendation: revCh > 0
          ? "Channel growth to local enterprises: promote local products through the E-Commerce subsystem and support MSME participation in events."
          : "Investigate the cause (fewer arrivals or lower spending per visitor) and consider packaged experiences that extend length of stay." });
    const sppv = pctChange(cur.economic.spendingPerVisitor, prev.economic.spendingPerVisitor);
    if (sppv !== null && Math.abs(sppv) >= 8)
      add({ id: "eco-sppv", category: "economic", severity: sppv > 0 ? "positive" : "warning",
        title: `Spending per visitor ${sppv > 0 ? "rose" : "fell"} ${pct(sppv)}`,
        detail: `Now ${peso(cur.economic.spendingPerVisitor)} per recorded arrival.`,
        recommendation: sppv < 0 ? "Develop higher-value offerings (guided heritage tours, surf lessons, food trails) to raise local spending." : undefined });
    const jobsCh = pctChange(cur.economic.jobsTotal, prev.economic.jobsTotal);
    if (jobsCh !== null && Math.abs(jobsCh) >= 5)
      add({ id: "eco-jobs", category: "economic", severity: jobsCh > 0 ? "positive" : "warning",
        title: `Tourism-related employment ${jobsCh > 0 ? "grew" : "declined"} ${pct(jobsCh)}`,
        detail: `${num(cur.economic.jobsTotal)} direct and indirect jobs in the latest reported month (previous: ${num(prev.economic.jobsTotal)}).` });
    if (cur.economic.revenue && cur.economic.revenueEstimated !== null && cur.economic.revenueEstimated / cur.economic.revenue > 0.5)
      add({ id: "eco-est", category: "data", severity: "info", title: "Most revenue figures are estimates",
        detail: `${((cur.economic.revenueEstimated / cur.economic.revenue) * 100).toFixed(0)}% of reported revenue is estimated rather than documented.`,
        recommendation: "Where possible, obtain documented figures (business permit renewals, tax receipts) to strengthen the assessment." });
  }

  // ---------------- Social ----------------
  if (cur.social.satisfaction === null) {
    add({ id: "soc-missing", category: "data", severity: "warning", title: "No visitor satisfaction data in this period",
      detail: "Visitor experience cannot be assessed.",
      recommendation: "Collect satisfaction surveys or connect the Sentiment Analysis subsystem." });
  } else {
    const s = cur.social.satisfaction;
    const ps = prev.social.satisfaction;
    if (s < 3.5)
      add({ id: "soc-low", category: "social", severity: "warning", title: `Visitor satisfaction is low (${s.toFixed(2)} / 5)`,
        detail: `Based on ${num(cur.social.respondents)} respondents.`,
        recommendation: "Review recent feedback summaries for recurring complaints (cleanliness, facilities, prices) and address the top issues at each destination." });
    if (ps !== null && Math.abs(s - ps) >= 0.15)
      add({ id: "soc-change", category: "social", severity: s > ps ? "positive" : "warning",
        title: `Visitor satisfaction ${s > ps ? "improved" : "declined"} (${ps.toFixed(2)} → ${s.toFixed(2)})`,
        detail: `Respondent-weighted average; ${num(cur.social.respondents)} respondents this period.` });
    else if (s >= 3.5)
      add({ id: "soc-ok", category: "social", severity: "positive", title: `Visitor satisfaction is ${s >= 4.2 ? "high" : "satisfactory"} (${s.toFixed(2)} / 5)`,
        detail: `Based on ${num(cur.social.respondents)} respondents.` });
  }

  // ---------------- Environmental ----------------
  if (cur.environment.records === 0) {
    add({ id: "env-missing", category: "data", severity: "warning", title: "No environmental records in this period",
      detail: "Resource use and waste impacts cannot be assessed.",
      recommendation: "Record waste, water and cleanliness monitoring results for each destination." });
  } else {
    const wpv = pctChange(cur.environment.wastePerVisitor, prev.environment.wastePerVisitor);
    if (wpv !== null && wpv >= 10)
      add({ id: "env-wpv", category: "environmental", severity: "warning", title: `Waste per visitor increased ${pct(wpv)}`,
        detail: `${num(cur.environment.wastePerVisitor, 2)} kg per visitor vs. ${num(prev.environment.wastePerVisitor, 2)} kg previously.`,
        recommendation: "Strengthen waste segregation, add bins and collection runs on peak days, and promote reusable containers among vendors." });
    else if (wpv !== null && wpv <= -10)
      add({ id: "env-wpv", category: "environmental", severity: "positive", title: `Waste per visitor decreased ${pct(wpv)}`,
        detail: `${num(cur.environment.wastePerVisitor, 2)} kg per visitor.` });
    const rr = cur.environment.recyclingRate;
    if (rr !== null && rr < 0.25)
      add({ id: "env-rr", category: "environmental", severity: "warning", title: `Low waste diversion rate (${(rr * 100).toFixed(1)}%)`,
        detail: `${num(cur.environment.recycled)} kg recycled out of ${num(cur.environment.waste)} kg generated.`,
        recommendation: "Coordinate with the MENRO on materials recovery, require segregation at establishments, and partner with junk shops/recyclers." });
    const poor = data.env.reduce((s, r) => s + r.waterPoor, 0);
    if (poor > 0)
      add({ id: "env-water", category: "environmental", severity: "critical", title: `${poor} poor water-quality result(s) recorded`,
        detail: "At least one monitoring result was rated poor in this period.",
        recommendation: "Verify results with the sanitary inspector / DENR-EMB, issue advisories if needed, and trace possible pollution sources." });
    if (cur.environment.cleanliness !== null && cur.environment.cleanliness < 3)
      add({ id: "env-clean", category: "environmental", severity: "warning", title: `Low site cleanliness score (${cur.environment.cleanliness.toFixed(2)} / 5)`,
        detail: "Average of cleanliness monitoring scores.",
        recommendation: "Schedule clean-up drives with barangays and community groups, especially before peak season." });
  }

  // ---------------- Governance ----------------
  const g = cur.governance;
  if (g.totalRecords > 0) {
    const pendShare = g.pending / g.totalRecords;
    if (pendShare > 0.3)
      add({ id: "gov-pending", category: "governance", severity: "warning", title: `${(pendShare * 100).toFixed(0)}% of records await verification`,
        detail: `${num(g.pending)} pending, ${num(g.verified)} verified, ${num(g.rejected)} rejected.`,
        recommendation: "Assign administrators to clear the verification queue so analytics rely on verified data." });
    else
      add({ id: "gov-ok", category: "governance", severity: "positive", title: `${((g.verificationRate ?? 0) * 100).toFixed(0)}% of records verified`,
        detail: `${num(g.verified)} of ${num(g.totalRecords)} records in the period.` });
  }
  const nc = data.compliance.non_compliant ?? 0;
  if (nc > 0)
    add({ id: "gov-nc", category: "governance", severity: "warning", title: `${nc} governance indicator(s) non-compliant`,
      detail: "See Governance › Indicators for details.",
      recommendation: "Review the non-compliant indicators and set corrective actions with responsible offices." });
  const importErrors = (g.imports.error ?? 0) + (g.imports.rejected ?? 0);
  if (importErrors > 0)
    add({ id: "gov-imports", category: "governance", severity: "warning", title: `${importErrors} subsystem import(s) failed or were rejected`,
      detail: "Check Import Logs for the reasons (invalid data, unknown destination, invalid key).",
      recommendation: "Coordinate with the responsible CONNECT-DAET subsystem team to correct their payloads." });

  // ---------------- Data completeness ----------------
  const gaps = data.coverage.filter((c) => c.records === 0);
  if (gaps.length && cur.arrivals.records > 0)
    add({ id: "data-gaps", category: "data", severity: "warning", title: `${gaps.length} month(s) without arrival records`,
      detail: `Missing: ${gaps.slice(0, 6).map((c) => bucketLabel(c.month, "month")).join(", ")}${gaps.length > 6 ? "…" : ""}.`,
      recommendation: "Complete missing reports before using totals for official comparisons." });
  if (cur.demoRecords > 0)
    add({ id: "demo", category: "data", severity: "info", title: "Period includes demonstration data",
      detail: `${num(cur.demoRecords)} demo records are included. Results are illustrative only and are not official statistics.` });

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
