import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, FileCheck2, Inbox, ListTodo } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { canVerify } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { resolvePeriod, todayManila } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { dateTime, humanize, num } from "@/lib/format";
import { one } from "@/lib/lookups";
import { Alert, Badge, Card, PageHeader, StatusBadge, Table, btn, td, th } from "@/components/ui";
import { KpiCard } from "@/components/KpiCard";
import { PeriodFilter } from "@/components/PeriodFilter";
import { HorizontalBarChart, COLORS } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Governance" };


const TABLE_LABELS: Record<string, string> = {
  tourist_arrivals: "Tourist arrivals",
  economic_records: "Economic",
  social_records: "Social",
  governance_indicators: "Governance indicators",
};

export default async function GovernancePage({ searchParams }: PageProps<"/governance">) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const supabase = await createClient();
  const verifier = canVerify(admin.role);

  const [analytics, sources] = await Promise.all([
    getPeriodAnalytics(period),
    supabase.from("data_sources").select("id, name, source_type, is_active, last_ingest_at").order("name"),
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
  const saved = one(sp.saved);

  return (
    <>
      <PageHeader
        title="Governance and Monitoring"
        description="Data submission, verification status, data sources, compliance indicators and administrative activity — supporting accountability and transparency of tourism records."
        actions={
          <>
            <Link href="/data/governance-indicators" className={btn.secondary}><ListTodo className="h-4 w-4" /> Governance indicators</Link>
          </>
        }
      />
      <div className="mb-4">
        <PeriodFilter current={period.key} start={period.start} end={period.end} grain={period.grain} maxDate={todayManila()} />
      </div>
      <div className="mb-4 space-y-3">
        {saved && <Alert tone="success">Record {saved}.</Alert>}
        {one(sp.error) && <Alert tone="error">{one(sp.error)}</Alert>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Verification rate" value={g.verificationRate !== null ? `${(g.verificationRate * 100).toFixed(1)}%` : "—"}
          icon={<FileCheck2 className="h-4 w-4" />} accent="emerald" sub={`${num(g.verified)} of ${num(g.totalRecords)} records in period`} change={null} changeLabel="" />
        <KpiCard label="Records in period" value={num(g.totalRecords)} icon={<ClipboardCheck className="h-4 w-4" />} accent="amber"
          sub={period.label} change={null} />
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
