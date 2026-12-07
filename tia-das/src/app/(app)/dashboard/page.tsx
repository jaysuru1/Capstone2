import type { Metadata } from "next";
import Link from "next/link";
import { Activity, Banknote, Briefcase, Gauge, Globe2, Leaf, MapPin, Smile, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { resolvePeriod, todayManila } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { getArrivalOverview } from "@/lib/analytics/extras";
import { ReportingCompleteness } from "@/components/ReportingCompleteness";
import { SeasonalityHeatmap } from "@/components/SeasonalityHeatmap";
import { HowComputed } from "@/components/HowComputed";
import { INDEX_METHODOLOGY, pctChange } from "@/lib/analytics/metrics";
import { compact, num, pesoCompact } from "@/lib/format";
import { Alert, Card, PageHeader, btn } from "@/components/ui";
import { KpiCard } from "@/components/KpiCard";
import { PeriodFilter } from "@/components/PeriodFilter";
import { InsightList } from "@/components/InsightList";
import { COLORS, HorizontalBarChart, IndexComparisonChart, TimeSeriesChart } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const [{ current, snap, prevSnap, insights, rows }, overview] = await Promise.all([
    getPeriodAnalytics(period),
    getArrivalOverview(todayManila()),
  ]);

  const idx = snap.indices;
  const pidx = prevSnap.indices;
  const indexRows = [
    { label: "Economic", current: idx.economic, previous: pidx.economic },
    { label: "Social", current: idx.social, previous: pidx.social },
    { label: "Environmental", current: idx.environmental, previous: pidx.environmental },
    { label: "Governance", current: idx.governance, previous: pidx.governance },
    { label: "Overall", current: idx.overall, previous: pidx.overall },
  ];
  const destRows = current.destinations
    .filter((d) => d.total > 0)
    .map((d) => ({ label: d.name, local: d.local, foreign: d.foreign }));

  return (
    <>
      <PageHeader
        title="Tourism Impact Dashboard"
        description={`Overview of tourism in Daet for ${period.label}. Compared with the previous equal-length period. Welcome, ${admin.fullName}.`}
      />
      <div className="mb-4">
        <PeriodFilter current={period.key} start={period.start} end={period.end} grain={period.grain} maxDate={todayManila()} />
      </div>
      {sp.denied && <div className="mb-4"><Alert tone="warning">You do not have access to that page.</Alert></div>}
      {current.errors.length > 0 && (
        <div className="mb-4">
          <Alert tone="error" title="Some analytics could not be loaded">{current.errors[0]}</Alert>
        </div>
      )}

      <section aria-label="Key performance indicators" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total tourist arrivals" value={num(snap.arrivals.total)} icon={<Users className="h-4 w-4" />}
          change={pctChange(snap.arrivals.total, prevSnap.arrivals.total || null)}
          sub={snap.arrivals.verifiedShare !== null ? `${(snap.arrivals.verifiedShare * 100).toFixed(0)}% from verified records` : "No arrival records"} />
        <KpiCard label="Local tourist arrivals" value={num(snap.arrivals.local)} icon={<MapPin className="h-4 w-4" />} accent="sky"
          change={pctChange(snap.arrivals.local, prevSnap.arrivals.local || null)} />
        <KpiCard label="Foreign tourist arrivals" value={num(snap.arrivals.foreign)} icon={<Globe2 className="h-4 w-4" />} accent="violet"
          change={pctChange(snap.arrivals.foreign, prevSnap.arrivals.foreign || null)}
          sub={snap.arrivals.foreignShare !== null ? `${(snap.arrivals.foreignShare * 100).toFixed(1)}% of arrivals` : undefined} />
        <KpiCard label="Estimated tourism revenue" value={pesoCompact(snap.economic.revenue)} icon={<Banknote className="h-4 w-4" />} accent="teal"
          change={pctChange(snap.economic.revenue, prevSnap.economic.revenue)}
          sub={snap.economic.revenue ? `Documented ${pesoCompact(snap.economic.revenueDocumented ?? 0)} · Estimated ${pesoCompact(snap.economic.revenueEstimated ?? 0)}` : "No economic records"} />
        <KpiCard label="Tourism-related employment" value={num(snap.economic.jobsTotal)} icon={<Briefcase className="h-4 w-4" />} accent="amber"
          change={pctChange(snap.economic.jobsTotal, prevSnap.economic.jobsTotal)}
          sub={snap.economic.jobsTotal !== null ? `Latest reported: ${num(snap.economic.jobsDirect)} direct, ${num(snap.economic.jobsIndirect)} indirect` : "No employment data"} />
        <KpiCard label="Visitor satisfaction" value={snap.social.satisfaction !== null ? `${snap.social.satisfaction.toFixed(2)} / 5` : "—"}
          icon={<Smile className="h-4 w-4" />} accent="emerald"
          change={pctChange(snap.social.satisfaction, prevSnap.social.satisfaction)}
          sub={`${num(snap.social.respondents)} respondents`} />
        <KpiCard label="Environmental sustainability" value={idx.environmental !== null ? `${idx.environmental} / 100` : "—"}
          icon={<Leaf className="h-4 w-4" />} accent="teal"
          change={pctChange(idx.environmental, pidx.environmental)}
          sub={snap.environment.recyclingRate !== null ? `Waste diversion ${(snap.environment.recyclingRate * 100).toFixed(1)}%` : "No environmental data"} />
        <KpiCard label="Overall tourism performance" value={idx.overall !== null ? `${idx.overall} / 100` : "—"}
          icon={<Gauge className="h-4 w-4" />} accent="navy"
          change={pctChange(idx.overall, pidx.overall)}
          sub="Composite of available impact indices" />
      </section>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card title="Tourist arrival trends" subtitle={`Total arrivals per ${period.grain}`}>
          <TimeSeriesChart data={rows} series={[{ key: "arrivals", label: "Total arrivals", color: COLORS.navy, type: "area" }]} />
        </Card>
        <Card title="Local vs. foreign tourists" subtitle="Stacked arrivals by visitor origin">
          <TimeSeriesChart data={rows} series={[
            { key: "local", label: "Local", color: COLORS.sky, type: "bar", stack: "a" },
            { key: "foreign", label: "Foreign", color: COLORS.violet, type: "bar", stack: "a" },
          ]} />
        </Card>
        <Card title="Estimated tourism revenue trends" subtitle="Documented vs. estimated figures are shown separately">
          <TimeSeriesChart data={rows} format="peso" series={[
            { key: "revenueDocumented", label: "Documented", color: COLORS.teal, type: "bar", stack: "r" },
            { key: "revenueEstimated", label: "Estimated", color: COLORS.violet, type: "bar", stack: "r" },
            { key: "spending", label: "Visitor spending", color: COLORS.navy, type: "line" },
          ]} />
        </Card>
        <Card title="Tourism employment statistics" subtitle="Average of reported monthly jobs per bucket">
          <TimeSeriesChart data={rows} series={[
            { key: "jobsDirect", label: "Direct jobs", color: COLORS.navy, type: "bar", stack: "j" },
            { key: "jobsIndirect", label: "Indirect jobs", color: COLORS.sky, type: "bar", stack: "j" },
          ]} />
        </Card>
        <Card title="Environmental indicator trends" subtitle="Waste generated (kg) and diversion rate (%)">
          <TimeSeriesChart data={rows} format="kg" rightFormat="percent" series={[
            { key: "waste", label: "Waste generated", color: COLORS.amber, type: "bar" },
            { key: "recycled", label: "Waste recycled", color: COLORS.teal, type: "bar" },
            { key: "recyclingRate", label: "Diversion rate", color: COLORS.navy, type: "line", axis: "right" },
          ]} />
        </Card>
        <Card title="Visitor satisfaction statistics" subtitle="Weighted rating (1–5) and number of respondents">
          <TimeSeriesChart data={rows} format="rating" rightFormat="number" series={[
            { key: "respondents", label: "Respondents", color: COLORS.slate, type: "bar", axis: "right" },
            { key: "satisfaction", label: "Satisfaction", color: COLORS.teal, type: "line" },
          ]} yDomain={[1, 5]} />
        </Card>
        <Card title="Tourism impact comparison" subtitle="Composite indices (0–100), selected vs. previous period">
          <IndexComparisonChart data={indexRows} />
          <details className="mt-3 text-xs text-slate-600">
            <summary className="cursor-pointer font-medium text-slate-700">How are the indices computed?</summary>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              {INDEX_METHODOLOGY.map((m) => (
                <li key={m.name}><strong>{m.name}:</strong> {m.formula}</li>
              ))}
            </ul>
          </details>
        </Card>
        <Card title="Arrivals by destination" subtitle="Local and foreign visitors in the selected period">
          <HorizontalBarChart data={destRows} bars={[
            { key: "local", label: "Local", color: COLORS.sky, stack: "d" },
            { key: "foreign", label: "Foreign", color: COLORS.violet, stack: "d" },
          ]} />
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Key insights" subtitle="Rule-based analysis of recorded data"
          actions={<Link className={btn.small} href={`/ai-analytics?${new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]).toString()}`}>AI analysis →</Link>}>
          <InsightList insights={insights} limit={6} />
        </Card>
        <Card title="Data status" subtitle="Records in the selected period">
          <dl className="space-y-2 text-sm">
            {[
              ["Arrival records", snap.arrivals.records],
              ["Economic records", snap.economic.records],
              ["Social records", snap.social.records],
              ["Environmental records", snap.environment.records],
              ["Verified (all types)", snap.governance.verified],
              ["Pending verification", snap.governance.pending],
              ["Subsystem imports accepted", snap.governance.imports.accepted ?? 0],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between border-b border-slate-100 pb-1.5">
                <dt className="text-slate-600">{k}</dt>
                <dd className="font-medium text-slate-800">{compact(Number(v))}</dd>
              </div>
            ))}
          </dl>
          <Link href="/governance" className={btn.secondary + " mt-4 w-full"}>
            <Activity className="h-4 w-4" /> Open verification queue
          </Link>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <Card title="Reporting completeness" subtitle={`Tourist arrival submissions for ${overview.monthLabel}`}>
          <ReportingCompleteness rows={overview.completeness} monthLabel={overview.monthLabel} />
          <HowComputed title="What does this show?">
            <p>A destination counts as <strong>reported</strong> when it has at least one arrival record dated this month that is not archived or rejected (pending records count).</p>
            <p>Destinations without a report are listed first so the MTCAO can follow them up. This panel always shows the current month, whatever period is selected above.</p>
          </HowComputed>
        </Card>
        <Card className="xl:col-span-2" title="Seasonality heatmap" subtitle="Tourist arrivals per destination per month, last 12 months">
          <SeasonalityHeatmap rows={overview.heatmap} monthLabels={overview.monthLabels} monthTotals={overview.monthTotals} max={overview.heatmapMax} />
          <HowComputed>
            <p>Each cell adds up local and foreign visitors in all arrival records for that destination and month (archived and rejected records excluded; pending records included, as on the rest of the dashboard).</p>
            <p>Darker cells mean more visitors. The colour uses a square-root scale so smaller destinations still show their seasonal pattern next to the busiest ones.</p>
          </HowComputed>
        </Card>
      </div>
      {overview.error && <div className="mt-4"><Alert tone="warning">Some arrival data could not be loaded: {overview.error}</Alert></div>}
    </>
  );
}
