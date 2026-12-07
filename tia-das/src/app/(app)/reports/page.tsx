import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Download, FileBarChart } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addMonths, bucketLabel, formatDate, isValidIso, resolvePeriod, todayManila, truncate } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { INDEX_METHODOLOGY, pctChange } from "@/lib/analytics/metrics";
import { AiOutputSchema } from "@/lib/ai/gemini";
import { dateTime, humanize, num, pct, peso } from "@/lib/format";
import { one } from "@/lib/lookups";
import { ROLE_LABELS } from "@/lib/roles";
import { Alert, Card, PageHeader, Table, btn, input, label, td, th } from "@/components/ui";
import { InsightList } from "@/components/InsightList";
import { AiAnalysisView } from "@/components/AiAnalysisView";
import { PrintButton } from "@/components/PrintButton";
import { SubmitButton } from "@/components/SubmitButton";
import { COLORS, HorizontalBarChart, IndexComparisonChart, TimeSeriesChart } from "@/components/charts/Charts";
import { REPORT_CATEGORIES, type ReportCategory } from "./categories";
import { generateReportAction } from "./actions";

export const metadata: Metadata = { title: "Reports" };

function KV({ rows }: { rows: [string, ReactNode, ReactNode?][] }) {
  return (
    <Table>
      <thead>
        <tr><th className={th}>Indicator</th><th className={th}>Selected period</th><th className={th}>Change vs. previous</th></tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map(([k, v, c]) => (
          <tr key={k}><td className={td}>{k}</td><td className={td + " font-medium"}>{v}</td><td className={td}>{c ?? "—"}</td></tr>
        ))}
      </tbody>
    </Table>
  );
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const today = todayManila();
  const catRaw = one(sp.category);
  const category = REPORT_CATEGORIES.find((c) => c.key === catRaw)?.key as ReportCategory | undefined;
  const start = isValidIso(one(sp.start)) ? one(sp.start)! : addMonths(truncate(today, "month"), -11);
  const end = isValidIso(one(sp.end)) ? one(sp.end)! : today;
  const grain = one(sp.grain) ?? "month";
  const show = Boolean(category && one(sp.run));

  const supabase = await createClient();
  const history = await supabase
    .from("analytics_summaries")
    .select("id, report_category, period_start, period_end, granularity, created_at")
    .order("created_at", { ascending: false })
    .limit(10);

  let report: ReactNode = null;
  if (show && category) {
    const period = resolvePeriod({ period: "custom", start, end, grain });
    const a = await getPeriodAnalytics(period);
    const { snap: s, prevSnap: p, rows, current } = a;
    const catInfo = REPORT_CATEGORIES.find((c) => c.key === category)!;
    const ch = (c: number | null, pr: number | null) => pct(pctChange(c, pr));
    const want = (k: ReportCategory) => category === k || category === "overall";

    let aiBlock: ReactNode = null;
    if (category === "ai" || category === "overall") {
      const { data: ai } = await supabase.from("ai_insights").select("*")
        .eq("period_start", period.start).eq("period_end", period.end)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const parsed = ai ? AiOutputSchema.safeParse(ai.output) : null;
      aiBlock = (
        <Card title="AI-generated tourism analysis" subtitle={ai ? `Generated ${dateTime(ai.created_at)} · ${ai.model}` : undefined}>
          {parsed?.success ? (
            <AiAnalysisView output={parsed.data} />
          ) : (
            <Alert tone="info">
              No AI analysis has been generated for exactly this period.{" "}
              <Link className="underline" href={`/ai-analytics?period=custom&start=${period.start}&end=${period.end}&grain=${period.grain}`}>
                Generate one in AI Analytics
              </Link>
              , then regenerate this report.
            </Alert>
          )}
        </Card>
      );
    }

    report = (
      <article className="space-y-4" aria-label="Generated report">
        <header className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 hidden border-b-2 border-navy-900 pb-3 text-center print:block">
            <p className="text-[11px] text-slate-700">Republic of the Philippines</p>
            <p className="text-[11px] text-slate-700">Province of Camarines Norte</p>
            <p className="text-sm font-semibold uppercase tracking-wide text-navy-900">Municipality of Daet</p>
            <p className="text-xs font-semibold text-navy-900">Municipal Tourism, Culture and Arts Office (MTCAO)</p>
            <p className="mt-1 text-[10px] text-slate-500">Daet Tourism Impact Assessment and Data Analytics System (TIA-DAS)</p>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-teal-brand">Municipality of Daet · Municipal Tourism, Culture and Arts Office</p>
          <h2 className="mt-1 text-xl font-semibold text-navy-900">{catInfo.label} report</h2>
          <p className="mt-1 text-sm text-slate-600">
            Reporting period: <strong>{formatDate(period.start)} – {formatDate(period.end)}</strong> (grouped by {period.grain}) ·
            Compared with {formatDate(period.prevStart)} – {formatDate(period.prevEnd)}
          </p>
          <p className="text-xs text-slate-500">Generated {dateTime(new Date().toISOString())} by {admin.fullName} · TIA-DAS (CONNECT-DAET.ph Subsystem 10)</p>
          {s.demoRecords > 0 && (
            <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs font-medium text-amber-900">
              This report includes {num(s.demoRecords)} DEMONSTRATION records. Figures are synthetic and are NOT official statistics of the Municipality of Daet.
            </p>
          )}
          <p className="mt-2 text-xs text-slate-500">Archived and rejected records are excluded. Economic figures distinguish documented from estimated values.</p>
        </header>

        {category === "overall" && (
          <Card title="Impact indices (0–100)">
            <IndexComparisonChart data={[
              { label: "Economic", current: s.indices.economic, previous: p.indices.economic },
              { label: "Social", current: s.indices.social, previous: p.indices.social },
              { label: "Environmental", current: s.indices.environmental, previous: p.indices.environmental },
              { label: "Governance", current: s.indices.governance, previous: p.indices.governance },
              { label: "Overall", current: s.indices.overall, previous: p.indices.overall },
            ]} />
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
              {INDEX_METHODOLOGY.map((m) => <li key={m.name}><strong>{m.name}:</strong> {m.formula}</li>)}
            </ul>
          </Card>
        )}

        {want("arrivals") && (
          <Card title="Tourist arrivals">
            <KV rows={[
              ["Total arrivals", num(s.arrivals.total), ch(s.arrivals.total, p.arrivals.total || null)],
              ["Local arrivals", num(s.arrivals.local), ch(s.arrivals.local, p.arrivals.local || null)],
              ["Foreign arrivals", num(s.arrivals.foreign), ch(s.arrivals.foreign, p.arrivals.foreign || null)],
              ["Foreign share", s.arrivals.foreignShare !== null ? `${(s.arrivals.foreignShare * 100).toFixed(1)}%` : "—"],
              ["Arrivals from verified records", s.arrivals.verifiedShare !== null ? `${(s.arrivals.verifiedShare * 100).toFixed(1)}%` : "—"],
            ]} />
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <TimeSeriesChart data={rows} series={[
                { key: "local", label: "Local", color: COLORS.sky, type: "bar", stack: "a" },
                { key: "foreign", label: "Foreign", color: COLORS.violet, type: "bar", stack: "a" },
              ]} />
              <HorizontalBarChart data={current.destinations.filter((d) => d.total > 0).map((d) => ({ label: d.name, total: d.total }))}
                bars={[{ key: "total", label: "Arrivals", color: COLORS.navy }]} />
            </div>
            <div className="mt-4">
              <Table>
                <thead><tr><th className={th}>Destination</th><th className={th}>Arrivals</th><th className={th}>Foreign</th><th className={th}>Avg/day</th><th className={th}>Peak day</th><th className={th}>Capacity</th><th className={th}>Pressure</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {current.destinations.map((d) => (
                    <tr key={d.id}>
                      <td className={td}>{d.name}</td><td className={td}>{num(d.total)}</td><td className={td}>{num(d.foreign)}</td>
                      <td className={td}>{num(d.avgDaily, 1)}</td><td className={td}>{num(d.peakDaily)}</td><td className={td}>{num(d.capacity)}</td>
                      <td className={td}>{d.pressure !== null ? `${(d.pressure * 100).toFixed(0)}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                {current.destinations.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50">
                      <td className={td + " font-semibold text-slate-900"}>Total</td>
                      <td className={td + " font-semibold text-slate-900"}>{num(current.destinations.reduce((t, d) => t + d.total, 0))}</td>
                      <td className={td + " font-semibold text-slate-900"}>{num(current.destinations.reduce((t, d) => t + d.foreign, 0))}</td>
                      <td className={td} /><td className={td} /><td className={td} /><td className={td} />
                    </tr>
                  </tfoot>
                )}
              </Table>
            </div>
          </Card>
        )}

        {want("economic") && (
          <Card title="Economic impact">
            <KV rows={[
              ["Tourism revenue (all)", peso(s.economic.revenue), ch(s.economic.revenue, p.economic.revenue)],
              ["  – documented", peso(s.economic.revenueDocumented)],
              ["  – estimated", peso(s.economic.revenueEstimated)],
              ["  – from verified records", peso(s.economic.revenueVerified)],
              ["Visitor spending", peso(s.economic.spending), ch(s.economic.spending, p.economic.spending)],
              ["Spending per recorded arrival", peso(s.economic.spendingPerVisitor), ch(s.economic.spendingPerVisitor, p.economic.spendingPerVisitor)],
              ["Tourism jobs (latest month)", num(s.economic.jobsTotal), ch(s.economic.jobsTotal, p.economic.jobsTotal)],
              ["Active establishments (latest)", num(s.economic.activeEstablishments)],
              ["New establishments", num(s.economic.newEstablishments)],
            ]} />
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <TimeSeriesChart data={rows} format="peso" series={[
                { key: "revenueDocumented", label: "Documented revenue", color: COLORS.teal, type: "bar", stack: "r" },
                { key: "revenueEstimated", label: "Estimated revenue", color: COLORS.violet, type: "bar", stack: "r" },
              ]} />
              <TimeSeriesChart data={rows} series={[
                { key: "jobsDirect", label: "Direct jobs", color: COLORS.navy, type: "bar", stack: "j" },
                { key: "jobsIndirect", label: "Indirect jobs", color: COLORS.sky, type: "bar", stack: "j" },
              ]} />
            </div>
          </Card>
        )}

        {want("social") && (
          <Card title="Social impact">
            <KV rows={[
              ["Visitor satisfaction (1–5, weighted)", s.social.satisfaction?.toFixed(2) ?? "—", ch(s.social.satisfaction, p.social.satisfaction)],
              ["Survey respondents", num(s.social.respondents)],
              ["Community participants", num(s.social.participants), ch(s.social.participants, p.social.participants)],
              ["Community events", num(s.social.events)],
              ["Cultural preservation activities", num(s.social.cultural)],
              ["Feedback summaries recorded", num(s.social.feedbackEntries)],
            ]} />
            <div className="mt-4">
              <TimeSeriesChart data={rows} format="rating" rightFormat="number" yDomain={[1, 5]} series={[
                { key: "respondents", label: "Respondents", color: COLORS.slate, type: "bar", axis: "right" },
                { key: "satisfaction", label: "Satisfaction", color: COLORS.teal, type: "line" },
              ]} />
            </div>
          </Card>
        )}

        {want("environmental") && (
          <Card title="Environmental impact">
            <KV rows={[
              ["Waste generated", s.environment.waste !== null ? `${num(s.environment.waste)} kg` : "—", ch(s.environment.waste, p.environment.waste)],
              ["Waste recycled / diverted", s.environment.recycled !== null ? `${num(s.environment.recycled)} kg` : "—"],
              ["Diversion rate", s.environment.recyclingRate !== null ? `${(s.environment.recyclingRate * 100).toFixed(1)}%` : "—"],
              ["Waste per visitor", s.environment.wastePerVisitor !== null ? `${num(s.environment.wastePerVisitor, 2)} kg` : "—", ch(s.environment.wastePerVisitor, p.environment.wastePerVisitor)],
              ["Water consumption", s.environment.water !== null ? `${num(s.environment.water)} m³` : "—"],
              ["Electricity consumption", s.environment.electricity !== null ? `${num(s.environment.electricity)} kWh` : "—"],
              ["Average cleanliness (1–5)", s.environment.cleanliness?.toFixed(2) ?? "—"],
              ["Waste-collection compliance", s.environment.compliance !== null ? `${s.environment.compliance.toFixed(1)}%` : "—"],
              ["Water-quality tests rated good", s.environment.waterGoodShare !== null ? `${(s.environment.waterGoodShare * 100).toFixed(0)}% of ${s.environment.waterTests}` : "—"],
            ]} />
            <div className="mt-4">
              <TimeSeriesChart data={rows} format="kg" rightFormat="percent" series={[
                { key: "waste", label: "Waste generated", color: COLORS.amber, type: "bar" },
                { key: "recycled", label: "Recycled", color: COLORS.teal, type: "bar" },
                { key: "recyclingRate", label: "Diversion rate", color: COLORS.navy, type: "line", axis: "right" },
              ]} />
            </div>
          </Card>
        )}

        {want("governance") && (
          <Card title="Governance indicators">
            <KV rows={[
              ["Records in period", num(s.governance.totalRecords)],
              ["Verified", num(s.governance.verified)],
              ["Pending verification", num(s.governance.pending)],
              ["Rejected", num(s.governance.rejected)],
              ["Verification rate", s.governance.verificationRate !== null ? `${(s.governance.verificationRate * 100).toFixed(1)}%` : "—"],
              ["Indicators assessed", num(s.governance.complianceAssessed)],
              ["Indicator compliance", s.governance.complianceRate !== null ? `${(s.governance.complianceRate * 100).toFixed(1)}%` : "—"],
              ...Object.entries(current.compliance).map(([k, v]) => [`  – ${humanize(k)}`, num(v)] as [string, string]),
              ["Subsystem imports accepted", num(s.governance.imports.accepted ?? 0)],
              ["Subsystem imports failed/rejected", num((s.governance.imports.error ?? 0) + (s.governance.imports.rejected ?? 0))],
            ]} />
          </Card>
        )}

        {category !== "ai" && (
          <Card title="Summary table by period">
            <Table>
              <thead>
                <tr>
                  <th className={th}>Period</th><th className={th}>Arrivals</th><th className={th}>Local</th><th className={th}>Foreign</th>
                  <th className={th}>Revenue</th><th className={th}>Satisfaction</th><th className={th}>Waste (kg)</th><th className={th}>Diversion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={String(r.bucket)}>
                    <td className={td}>{bucketLabel(String(r.bucket), period.grain)}</td>
                    <td className={td}>{num(r.arrivals as number | null)}</td><td className={td}>{num(r.local as number | null)}</td>
                    <td className={td}>{num(r.foreign as number | null)}</td><td className={td}>{peso(r.revenue as number | null)}</td>
                    <td className={td}>{r.satisfaction != null ? Number(r.satisfaction).toFixed(2) : "—"}</td>
                    <td className={td}>{num(r.waste as number | null)}</td>
                    <td className={td}>{r.recyclingRate != null ? `${r.recyclingRate}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-slate-900">
                    <td className={td + " font-semibold text-slate-900"}>Total</td>
                    <td className={td + " font-semibold text-slate-900"}>{num(s.arrivals.total)}</td>
                    <td className={td + " font-semibold text-slate-900"}>{num(s.arrivals.local)}</td>
                    <td className={td + " font-semibold text-slate-900"}>{num(s.arrivals.foreign)}</td>
                    <td className={td + " font-semibold text-slate-900"}>{peso(s.economic.revenue)}</td>
                    <td className={td + " font-semibold text-slate-900"}>
                      {s.social.satisfaction != null ? s.social.satisfaction.toFixed(2) : "—"}{" "}
                      <span className="text-xs font-normal text-slate-500">avg</span>
                    </td>
                    <td className={td + " font-semibold text-slate-900"}>{num(s.environment.waste)}</td>
                    <td className={td + " font-semibold text-slate-900"}>
                      {s.environment.recyclingRate != null ? `${(s.environment.recyclingRate * 100).toFixed(1)}%` : "—"}
                    </td>
                  </tr>
                </tfoot>
              )}
            </Table>
          </Card>
        )}

        {category !== "ai" && (
          <Card title="Analytical findings (rule-based)">
            <InsightList insights={a.insights.filter((i) => category === "overall" || i.category === category || (category === "environmental" && i.category === "environmental") || i.category === "data")} />
          </Card>
        )}

        {aiBlock}

        <section className="print-avoid rounded-xl border border-slate-200 bg-white p-6 shadow-sm" aria-label="Signatories">
          <div className="grid gap-8 text-sm sm:grid-cols-3 print:grid-cols-3">
            {[
              { title: "Prepared by", name: admin.fullName, role: ROLE_LABELS[admin.role] },
              { title: "Reviewed and verified by", name: "", role: "Tourism Administrator" },
              { title: "Noted by", name: "", role: "Municipal Tourism Officer, MTCAO" },
            ].map((s) => (
              <div key={s.title}>
                <p className="text-xs text-slate-500">{s.title}:</p>
                <div className="mt-10 border-b border-slate-700 pb-0.5 text-center font-semibold uppercase text-slate-800">{s.name || "\u00a0"}</div>
                <p className="mt-1 text-center text-xs text-slate-600">{s.role}</p>
                <p className="mt-3 text-xs text-slate-500">Date: ______________________</p>
              </div>
            ))}
          </div>
        </section>

        <p className="text-center text-[11px] text-slate-500">
          — End of report · TIA-DAS · Data are from the TIA-DAS database as of generation time —
        </p>
      </article>
    );
  }

  const catCsv = REPORT_CATEGORIES.find((c) => c.key === category)?.csv ?? "summary";

  return (
    <>
      <PageHeader
        title="Reports"
        description="Generate tourism impact reports for monitoring, evaluation, planning and decision-making. Export data to CSV or print / save as PDF."
        actions={show ? (
          <>
            <Link className={btn.secondary} prefetch={false} href={`/api/reports/export?category=${catCsv}&start=${start}&end=${end}&grain=${grain}`}>
              <Download className="h-4 w-4" /> Export CSV
            </Link>
            <PrintButton />
          </>
        ) : undefined}
      />
      {one(sp.error) && <div className="mb-4"><Alert tone="error">{one(sp.error)}</Alert></div>}

      <Card className="no-print mb-4" title="Report settings">
        <form action={generateReportAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label htmlFor="category" className={label}>Report category</label>
            <select id="category" name="category" defaultValue={category ?? "overall"} className={input}>
              {REPORT_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="start" className={label}>From</label>
            <input id="start" name="start" type="date" defaultValue={start} max={today} required className={input} />
          </div>
          <div>
            <label htmlFor="end" className={label}>To</label>
            <input id="end" name="end" type="date" defaultValue={end} max={today} required className={input} />
          </div>
          <div>
            <label htmlFor="grain" className={label}>Group by</label>
            <select id="grain" name="grain" defaultValue={grain} className={input}>
              <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option>
              <option value="quarter">Quarter</option><option value="year">Year</option>
            </select>
          </div>
          <div className="flex items-end lg:col-span-5">
            <SubmitButton pendingText="Generating…" icon={<FileBarChart className="h-4 w-4" />}>Generate report</SubmitButton>
          </div>
        </form>
      </Card>

      {report}

      <Card className="no-print mt-4" title="Recently generated reports">
        {history.data?.length ? (
          <Table>
            <thead><tr><th className={th}>Generated</th><th className={th}>Category</th><th className={th}>Period</th><th className={th}></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {history.data.map((h) => {
                const key = h.report_category === "governance" ? "governance" : h.report_category;
                return (
                  <tr key={h.id}>
                    <td className={td}>{dateTime(h.created_at)}</td>
                    <td className={td}>{REPORT_CATEGORIES.find((c) => c.key === key)?.label ?? h.report_category}</td>
                    <td className={td}>{formatDate(h.period_start)} – {formatDate(h.period_end)}</td>
                    <td className={td}>
                      <Link className={btn.small} href={`/reports?category=${key}&start=${h.period_start}&end=${h.period_end}&grain=${h.granularity}&run=${h.id}`}>Open</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        ) : (
          <p className="text-sm text-slate-500">No reports generated yet.</p>
        )}
      </Card>
    </>
  );
}
