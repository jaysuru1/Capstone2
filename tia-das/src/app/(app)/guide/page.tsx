import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { BookOpen, ClipboardCheck, Eye, FilePen, LifeBuoy, ShieldCheck } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { ROLE_LABELS, type RoleCode } from "@/lib/roles";
import { Badge, Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "User Guide" };

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2 text-sm text-slate-700">
      {items.map((it, i) => (
        <li key={i} className="flex gap-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{i + 1}</span>
          <span className="pt-0.5 leading-relaxed">{it}</span>
        </li>
      ))}
    </ol>
  );
}

const L = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="font-medium text-navy-800 underline decoration-slate-300 underline-offset-2 hover:decoration-navy-800">{children}</Link>
);

const ROLES: { code: RoleCode; icon: ReactNode; can: string[]; cannot: string[] }[] = [
  {
    code: "encoder",
    icon: <FilePen className="h-5 w-5" />,
    can: ["Add, edit, archive and restore tourism records", "View every dashboard, report and forecast", "Export data to CSV"],
    cannot: ["Verify or reject records", "Manage accounts or data sources"],
  },
  {
    code: "admin",
    icon: <ShieldCheck className="h-5 w-5" />,
    can: ["Verify or reject submitted records", "Create and deactivate accounts", "Manage destinations, data sources and API keys", "Read the audit logs"],
    cannot: ["Add or edit records (this keeps entry and approval separate)"],
  },
  {
    code: "viewer",
    icon: <Eye className="h-5 w-5" />,
    can: ["View dashboards, destinations, reports and forecasts", "Print reports and export CSV"],
    cannot: ["Change any data"],
  },
];

export default async function GuidePage() {
  const admin = await requireAdmin();

  return (
    <>
      <PageHeader
        title="User Guide"
        description="How to use TIA-DAS, the Daet Tourism Impact Assessment and Data Analytics System of the MTCAO. Start with the section for your role."
      />

      <Card title="Roles in TIA-DAS" subtitle={`You are signed in as: ${ROLE_LABELS[admin.role]}`}>
        <div className="grid gap-4 md:grid-cols-3">
          {ROLES.map((r) => (
            <div key={r.code} className={`rounded-lg border p-4 ${r.code === admin.role ? "border-navy-800 bg-navy-900/[0.03]" : "border-slate-200"}`}>
              <div className="mb-2 flex items-center gap-2 text-navy-900">
                {r.icon}
                <h3 className="font-semibold">{ROLE_LABELS[r.code]}</h3>
                {r.code === admin.role && <Badge tone="navy">You</Badge>}
              </div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Can</p>
              <ul className="mb-2 mt-1 list-disc space-y-0.5 pl-4 text-sm text-slate-700">{r.can.map((c) => <li key={c}>{c}</li>)}</ul>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cannot</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-slate-600">{r.cannot.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Data Encoder: recording data" subtitle="From the field report to the system">
          <Steps items={[
            <>Open the module for the data you have: <L href="/data/arrivals">Tourist Arrivals</L>, <L href="/data/economic">Economic Impact</L>, <L href="/data/social">Social Impact</L> or <L href="/data/environmental">Environmental Impact</L>.</>,
            <>Click the <strong>Add</strong> button at the top right, fill in the form and save. Required fields are marked; the system rejects future dates and impossible values.</>,
            <>Have many rows from a subsystem&apos;s spreadsheet? Use <L href="/import-csv">Import CSV</L>: download the template, upload the file, check it, then import the ready rows.</>,
            <>The record is saved as <Badge tone="amber">Pending</Badge> until the Tourism Administrator reviews it. Pending records already appear in dashboards so trends stay current.</>,
            <>If a record is <Badge tone="red">Rejected</Badge>, read the reason under its status, correct it with <strong>Edit</strong> and it returns to Pending for another review.</>,
            <>Records are never deleted. Use <strong>Archive</strong> (with a reason) for entries made by mistake; they can be restored.</>,
          ]} />
        </Card>

        <Card title="Tourism Administrator: reviewing data" subtitle="Keeping the figures trustworthy">
          <Steps items={[
            <>Subsystem data that arrives as a spreadsheet can be brought in with <L href="/import-csv">Import CSV</L>. Imported rows are pending like any other record.</>,
            <>Yellow numbers in the sidebar show how many records are waiting for review in each module. <L href="/governance">Governance</L> shows the total and the verification queue.</>,
            <>Open a module, filter by <strong>Pending</strong>, check each record against its source document, then click <strong>Verify</strong> or <strong>Reject</strong> (a reason is required to reject).</>,
            <>Use the <strong>Reporting completeness</strong> panel on the <L href="/dashboard">Dashboard</L> to see which destinations have not submitted arrivals this month and follow them up.</>,
            <>Manage accounts in <L href="/admins">Administrator Management</L>, destinations and data sources in <L href="/destinations">Destinations</L> and <L href="/data-sources">Data Sources</L>.</>,
            <>Every change is recorded in the <L href="/audit-logs">Audit Logs</L>, which cannot be edited by anyone.</>,
          ]} />
        </Card>

        <Card title="Analyzing tourism impact" subtitle="For every role">
          <Steps items={[
            <>The <L href="/dashboard">Dashboard</L> summarizes arrivals, revenue, employment, satisfaction and environmental indicators. Change the period at the top; each figure is compared with the previous period of the same length.</>,
            <>The <strong>Seasonality heatmap</strong> on the Dashboard shows busy and quiet months per destination; darker means more visitors.</>,
            <><L href="/destinations">Destinations</L> gives each site its own profile: arrivals, spending, satisfaction and waste for the last 12 months.</>,
            <><L href="/forecasting">Forecasting</L> projects the next months from past data. It needs at least 6 complete months and is a planning aid, not a promise.</>,
            <><L href="/ai-analytics">AI Analytics</L> writes a narrative analysis with recommendations from aggregated figures only. Rule-based insights are always available, even without AI.</>,
            <>Look for <strong>&ldquo;How is this computed?&rdquo;</strong> under charts and tables for the exact formula behind a number.</>,
          ]} />
        </Card>

        <Card title="Reports and exports" subtitle="Sharing results with the LGU">
          <Steps items={[
            <>Go to <L href="/reports">Reports</L>, choose a category (overall, arrivals, economic, social, environmental, governance or AI) and a date range, then click <strong>Generate report</strong>.</>,
            <>Click <strong>Print / Save as PDF</strong>. The printed report carries the Municipality of Daet / MTCAO heading and signature lines for <em>Prepared by</em>, <em>Reviewed and verified by</em> and <em>Noted by</em>.</>,
            <>Click <strong>Export CSV</strong> to open the data in Excel. Module tables can be exported the same way; the export follows your filters and includes a totals row.</>,
            <>If a report mentions <strong>demonstration records</strong>, those figures are sample data, not official statistics. A Tourism Administrator can archive them in <L href="/settings">Settings</L>.</>,
          ]} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Frequently asked questions">
          <dl className="space-y-3 text-sm">
            {[
              ["Why is a figure on the Dashboard different from the verified total?", "Dashboards include pending records so they stay current. Rejected and archived records are always left out. The KPI cards show what share of arrivals comes from verified records."],
              ["Why can't I see the Verify button?", "Only the Tourism Administrator verifies. Encoders submit, and the separation of duties is enforced by the database itself, not just hidden in the screen."],
              ["Can I delete a wrong record?", "No. Archive it with a reason instead. This keeps a complete audit trail, which is required for government data."],
              ["Is any personal data stored?", "No. TIA-DAS stores aggregated counts per destination and date, never names or contact details of tourists."],
              ["How do other CONNECT-DAET subsystems send data?", "Through the ingestion API using an API key issued in Data Sources. Imported records arrive as Pending and are listed in Import Logs."],
            ].map(([q, a]) => (
              <div key={q}>
                <dt className="font-medium text-slate-800">{q}</dt>
                <dd className="mt-0.5 text-slate-600">{a}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Need help?">
          <div className="space-y-3 text-sm text-slate-600">
            <p className="flex gap-2"><LifeBuoy className="h-4 w-4 shrink-0 text-navy-800" /> Forgot your password or locked out? Ask the Tourism Administrator to check your account in Administrator Management.</p>
            <p className="flex gap-2"><ClipboardCheck className="h-4 w-4 shrink-0 text-navy-800" /> Found wrong data? Encoders correct it with Edit; administrators can reject it with a reason.</p>
            <p className="flex gap-2"><BookOpen className="h-4 w-4 shrink-0 text-navy-800" /> TIA-DAS is Subsystem 10 of CONNECT-DAET.ph, developed for the Municipal Tourism, Culture and Arts Office of Daet.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
