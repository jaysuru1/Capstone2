import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { canVerify } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { dateTime, humanize } from "@/lib/format";
import { todayManila } from "@/lib/period";
import { Badge, Card, PageHeader, StatusBadge, Table, btn, td, th } from "@/components/ui";
import { CreateSourceForm, GenerateKeyForm } from "./SourceForms";
import { revokeKeyAction, toggleSourceAction } from "./actions";

export const metadata: Metadata = { title: "Data Sources" };

export default async function DataSourcesPage() {
  const admin = await requireAdmin();
  const manage = canVerify(admin.role);
  const supabase = await createClient();
  const { data: sources } = await supabase
    .from("data_sources")
    .select("id, code, name, source_type, subsystem_number, description, api_key_prefix, api_key_created_at, last_ingest_at, is_active")
    .order("source_type")
    .order("name");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-tiadas-domain";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const endpoint = `${proto}://${host}/api/analytics/ingest`;
  const today = todayManila();

  const example = JSON.stringify(
    {
      events: [
        { event_id: `rewards-${today}-bagasbas`, event_type: "tourist_arrivals", data: { report_date: today, destination: "bagasbas-beach", local_count: 120, foreign_count: 8 } },
        { event_id: `sentiment-${today.slice(0, 7)}-all`, event_type: "visitor_feedback", data: { report_date: today, satisfaction_rating: 4.3, respondents: 57, feedback_summary: "Positive on cleanliness; requests for more signage." } },
      ],
    },
    null,
    2,
  );

  return (
    <>
      <PageHeader
        title="Data Sources and CONNECT-DAET Integration"
        description="Sources of tourism records, including the CONNECT-DAET subsystems that send aggregated data to TIA-DAS through the ingestion API."
      />

      <Card title="Registered data sources">
        <Table>
          <thead>
            <tr>
              <th className={th}>Source</th><th className={th}>Type</th><th className={th}>Status</th>
              <th className={th}>API key</th><th className={th}>Last import</th>{manage && <th className={th}>Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(sources ?? []).map((s) => (
              <tr key={s.id}>
                <td className={td}>
                  <p className="font-medium text-slate-800">{s.name}</p>
                  <p className="text-xs text-slate-500"><code>{s.code}</code>{s.subsystem_number ? ` · Subsystem ${s.subsystem_number}` : ""}</p>
                  {s.description && <p className="mt-0.5 max-w-md text-xs text-slate-500">{s.description}</p>}
                </td>
                <td className={td}>{humanize(s.source_type)}</td>
                <td className={td}><StatusBadge value={s.is_active ? "active" : "inactive"} /></td>
                <td className={td + " text-xs"}>
                  {s.api_key_prefix ? (
                    <>
                      <code>{s.api_key_prefix}…</code>
                      <p className="text-slate-500">since {dateTime(s.api_key_created_at)}</p>
                    </>
                  ) : (
                    <Badge tone="slate">No key</Badge>
                  )}
                </td>
                <td className={td + " text-xs"}>{dateTime(s.last_ingest_at)}</td>
                {manage && (
                  <td className={td}>
                    <div className="flex max-w-md flex-wrap items-start gap-1.5">
                      {s.source_type !== "manual" && <GenerateKeyForm id={s.id} hasKey={Boolean(s.api_key_prefix)} />}
                      {s.api_key_prefix && (
                        <form action={revokeKeyAction.bind(null, s.id)}>
                          <button className={btn.small + " text-red-700"} type="submit">Revoke key</button>
                        </form>
                      )}
                      <form action={toggleSourceAction.bind(null, s.id, !s.is_active)}>
                        <button className={btn.small} type="submit">{s.is_active ? "Deactivate" : "Activate"}</button>
                      </form>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {manage && (
          <Card title="Add a data source">
            <CreateSourceForm />
          </Card>
        )}
        <Card title="Ingestion API for CONNECT-DAET subsystems" subtitle="Aggregated data only — never send names, contact details or other personal data.">
          <div className="space-y-3 text-sm text-slate-700">
            <p><strong>Endpoint:</strong> <code className="break-all">POST {endpoint}</code></p>
            <p><strong>Authentication:</strong> <code>Authorization: Bearer &lt;API key&gt;</code> (one key per source; generate above).</p>
            <p><strong>Event types:</strong> <code>tourist_arrivals</code>, <code>economic_activity</code>, <code>visitor_feedback</code>, <code>community_activity</code>, <code>environmental_reading</code>.</p>
            <p>Each event needs a unique <code>event_id</code> per source. Re-sent events are reported as <em>duplicate</em> and ignored. Accepted events are stored as <em>pending</em> records for verification. Unknown fields are rejected.</p>
            <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{`curl -X POST ${endpoint} \\
  -H "Authorization: Bearer tiadas_xxx" \\
  -H "Content-Type: application/json" \\
  -d '${example.replace(/'/g, "\\'")}'`}</pre>
            <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900"><strong>No API connection yet?</strong> A subsystem can export its data as a CSV file instead. A Data Encoder or Tourism Administrator uploads it on the <Link className="underline" href="/import-csv">Import CSV</Link> page; the rows get the same checks, duplicate protection and pending review as API events.</p>
            <p className="text-xs text-slate-500">Responses: 200 all accepted/duplicate · 207 partially accepted · 422 all rejected · 401 invalid key · 403 inactive source. See README for full field lists.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
