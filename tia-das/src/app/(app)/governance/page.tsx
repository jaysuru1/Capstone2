import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, FileCheck2, Inbox, ListTodo, Plus } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { canVerify, canWrite } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { resolvePeriod, todayManila, formatDate } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { MODULES } from "@/lib/modules/definitions";
import { dateTime, humanize, num } from "@/lib/format";
import { one } from "@/lib/lookups";
import { Alert, Badge, Card, DemoBanner, EmptyState, PageHeader, StatusBadge, Table, btn, td, th } from "@/components/ui";
import { KpiCard } from "@/components/KpiCard";
import { PeriodFilter } from "@/components/PeriodFilter";
import { RowActions } from "@/components/records/RowActions";
import { HorizontalBarChart, COLORS } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Governance" };

const QUEUE_SOURCES = [
  { mod: MODULES.arrivals, date: "report_date", describe: (r: Row) => `${num(r.total_count as number)} arrivals` },
  { mod: MODULES.economic, date: "period_start", describe: (r: Row) => `Revenue ₱${num(r.tourism_revenue as number)} (${r.data_basis})` },
  { mod: MODULES.social, date: "report_date", describe: (r: Row) => (r.satisfaction_rating ? `Satisfaction ${r.satisfaction_rating}/5` : "Social record") },
  { mod: MODULES.environmental, date: "report_date", describe: (r: Row) => (r.waste_kg ? `Waste ${num(r.waste_kg as number)} kg` : "Environmental record") },
  { mod: MODULES["governance-indicators"], date: "period_start", describe: (r: Row) => String(r.indicator ?? "Indicator") },
];
type Row = Record<string, unknown>;

const TABLE_LABELS: Record<string, string> = {
  tourist_arrivals: "Tourist arrivals",
  economic_records: "Economic",
  social_records: "Social",
  environmental_records: "Environmental",
  governance_indicators: "Governance indicators",
};

export default async function GovernancePage({ searchParams }: PageProps<"/governance">) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const supabase = await createClient();
  const verifier = canVerify(admin.role);

  const [analytics, sources, ...queues] = await Promise.all([
    getPeriodAnalytics(period),
    supabase.from("data_sources").select("id, name, source_type, is_active, last_ingest_at").order("name"),
    ...QUEUE_SOURCES.map((q) =>
      supabase
        .from(q.mod.table)
        .select("*, destination:destinations(name), source:data_sources(name)", { count: "exact" })
        .eq("verification_status", "pending")
        .is("archived_at", null)
        .order("created_at", { ascending: true })
        .limit(8),
    ),
  ]);
  const recent = verifier
    ? await supabase.from("audit_logs").select("id, occurred_at, actor_email, actor_label, action, entity").order("occurred_at", { ascending: false }).limit(8)
    : null;

  const g = analytics.snap.governance;
  const statusRows = Object.keys(TABLE_LABELS).map((t) => {
    const rows = analytics.current.governance.filter((r) => r.table === t);
    const get = (s: string) => rows.find((r) => r.status === s)?.count ?? 0;
    return { label: TABLE_LABELS[t], verified: get("verified"), pending: get("pending"), rejected: get("rejected") };
  });
  const queueTotal = queues.reduce((s, q) => s + (q.count ?? 0), 0);
  const backUrl = `/governance?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => typeof v === "string" && !["saved", "error"].includes(k)) as [string, string][]).toString()}`;
  const saved = one(sp.saved);

  return (
    <>
      <PageHeader
        title="Governance and Monitoring"
        description="Data submission, verification status, data sources, compliance indicators and administrative activity — supporting accountability and transparency of tourism records."
        actions={
          <>
            <Link href="/data/governance-indicators" className={btn.secondary}><ListTodo className="h-4 w-4" /> Governance indicators</Link>
            {canWrite(admin.role) && (
              <Link href="/data/governance-indicators/new" className={btn.primary}><Plus className="h-4 w-4" /> Add indicator</Link>
            )}
          </>
        }
      />
      <div className="mb-4">
        <PeriodFilter current={period.key} start={period.start} end={period.end} grain={period.grain} maxDate={todayManila()} />
      </div>
      <div className="mb-4 space-y-3">
        {saved && <Alert tone="success">Record {saved}.</Alert>}
        {one(sp.error) && <Alert tone="error">{one(sp.error)}</Alert>}
        <DemoBanner count={analytics.snap.demoRecords} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Verification rate" value={g.verificationRate !== null ? `${(g.verificationRate * 100).toFixed(1)}%` : "—"}
          icon={<FileCheck2 className="h-4 w-4" />} accent="emerald" sub={`${num(g.verified)} of ${num(g.totalRecords)} records in period`} change={null} changeLabel="" />
        <KpiCard label="Awaiting verification (all time)" value={num(queueTotal)} icon={<ClipboardCheck className="h-4 w-4" />} accent="amber"
          sub={`${num(g.pending)} within selected period`} change={null} />
        <KpiCard label="Indicator compliance" value={g.complianceRate !== null ? `${(g.complianceRate * 100).toFixed(1)}%` : "—"}
          icon={<ListTodo className="h-4 w-4" />} accent="teal" sub={`${num(g.complianceAssessed)} indicators assessed`} change={null} />
        <KpiCard label="Subsystem imports" value={num(Object.values(g.imports).reduce((a, b) => a + b, 0))} icon={<Inbox className="h-4 w-4" />} accent="sky"
          sub={`${num(g.imports.accepted ?? 0)} accepted · ${num((g.imports.rejected ?? 0) + (g.imports.error ?? 0))} failed · ${num(g.imports.duplicate ?? 0)} duplicates`} change={null} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Record verification status by type" subtitle={period.label}>
          <HorizontalBarChart data={statusRows} bars={[
            { key: "verified", label: "Verified", color: COLORS.teal, stack: "s" },
            { key: "pending", label: "Pending", color: COLORS.amber, stack: "s" },
            { key: "rejected", label: "Rejected", color: COLORS.red, stack: "s" },
          ]} />
        </Card>
        <Card title="Data sources" actions={<Link href="/data-sources" className={btn.small}>Manage</Link>}>
          <Table>
            <thead><tr><th className={th}>Source</th><th className={th}>Type</th><th className={th}>Status</th><th className={th}>Last import</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(sources.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td className={td}>{s.name}</td>
                  <td className={td}>{humanize(s.source_type)}</td>
                  <td className={td}><StatusBadge value={s.is_active ? "active" : "inactive"} /></td>
                  <td className={td + " text-xs"}>{dateTime(s.last_ingest_at)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      <Card className="mt-4" title="Verification queue" subtitle={verifier ? "Oldest pending submissions first. Verify accurate records or reject with a reason." : "Only administrators can verify records."}>
        {queueTotal === 0 ? (
          <EmptyState title="No records awaiting verification" />
        ) : (
          <div className="space-y-6">
            {QUEUE_SOURCES.map((q, i) => {
              const res = queues[i];
              const rows = (res.data ?? []) as Row[];
              if (!rows.length) return null;
              return (
                <div key={q.mod.key}>
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900">
                    {q.mod.title} <Badge tone="amber">{num(res.count ?? 0)} pending</Badge>
                    {(res.count ?? 0) > rows.length && (
                      <Link className="text-xs font-normal text-navy-700 underline" href={`/data/${q.mod.key}?status=pending`}>view all</Link>
                    )}
                  </h3>
                  <Table>
                    <thead><tr><th className={th}>Date</th><th className={th}>Destination</th><th className={th}>Summary</th><th className={th}>Source</th><th className={th}>Submitted</th><th className={th}>Actions</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((r) => (
                        <tr key={String(r.id)}>
                          <td className={td}>{formatDate(String(r[q.date]))}{Boolean(r.is_demo) && <> <Badge tone="amber">Demo</Badge></>}</td>
                          <td className={td}>{(r.destination as { name: string } | null)?.name ?? "Municipality-wide"}</td>
                          <td className={td}>{q.describe(r)}</td>
                          <td className={td + " text-xs"}>{(r.source as { name: string } | null)?.name ?? "—"}</td>
                          <td className={td + " text-xs"}>{dateTime(String(r.created_at))}</td>
                          <td className={td}>
                            <RowActions moduleKey={q.mod.key} id={String(r.id)} archived={false} status="pending"
                              canWrite={false} canVerify={verifier} hasVerification returnTo={backUrl} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {recent && (
        <Card className="mt-4" title="Recent administrative activity" actions={<Link href="/audit-logs" className={btn.small}>Full audit log</Link>}>
          <Table>
            <thead><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>Action</th><th className={th}>Entity</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(recent.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td className={td + " text-xs"}>{dateTime(a.occurred_at)}</td>
                  <td className={td}>{a.actor_email ?? a.actor_label}</td>
                  <td className={td}><Badge tone="navy">{a.action}</Badge></td>
                  <td className={td}>{humanize(a.entity)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
