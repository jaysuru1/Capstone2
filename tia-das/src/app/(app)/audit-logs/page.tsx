import type { Metadata } from "next";
import Link from "next/link";
import { Lock } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, humanize } from "@/lib/format";
import { isValidIso } from "@/lib/period";
import { one, sanitizeSearch } from "@/lib/lookups";
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, Table, btn, input, td, th } from "@/components/ui";

export const metadata: Metadata = { title: "Audit Logs" };
const PAGE_SIZE = 40;
const ACTIONS = [
  "login", "logout", "login_denied", "create", "update", "archive", "restore", "verify", "reject",
  "admin_access_change", "admin_account_created", "admin_account_deleted", "password_changed", "report_generated", "report_exported",
  "ai_analysis_generated", "ai_analysis_failed", "forecast_saved", "api_key_generated", "api_key_revoked", "demo_data_archived",
];
const ENTITIES = [
  "tourist_arrivals", "economic_records", "social_records", "environmental_records", "governance_indicators",
  "destinations", "data_sources", "admin_profiles", "auth", "report", "analytics_summaries", "ai_insights", "forecasts", "system",
];

export default async function AuditLogsPage({ searchParams }: PageProps<"/audit-logs">) {
  await requireAdmin(["super_admin", "admin"]);
  const sp = await searchParams;
  const action = one(sp.action);
  const entity = one(sp.entity);
  const actor = sanitizeSearch(one(sp.actor));
  const actorId = one(sp.actor_id);
  const from = one(sp.from);
  const to = one(sp.to);
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const supabase = await createClient();
  let q = supabase.from("audit_logs").select("*", { count: "exact" });
  if (action && ACTIONS.includes(action)) q = q.eq("action", action);
  if (entity && ENTITIES.includes(entity)) q = q.eq("entity", entity);
  if (actor) q = q.ilike("actor_email", `%${actor}%`);
  if (actorId && /^[0-9a-f-]{36}$/i.test(actorId)) q = q.eq("actor_id", actorId);
  if (isValidIso(from)) q = q.gte("occurred_at", `${from}T00:00:00+08:00`);
  if (isValidIso(to)) q = q.lte("occurred_at", `${to}T23:59:59.999+08:00`);
  const { data, count, error } = await q.order("occurred_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const href = (p: number) => {
    const u = new URLSearchParams();
    Object.entries({ action, entity, actor, actor_id: actorId, from, to, page: String(p) }).forEach(([k, v]) => v && u.set(k, v));
    return `/audit-logs?${u.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Audit Logs"
        description="Immutable record of logins, data changes, verifications, report generation, imports and administrative changes."
      />
      <div className="mb-4">
        <Alert tone="info" title="Tamper-resistant">
          <span className="inline-flex items-center gap-1"><Lock className="h-3.5 w-3.5" /> Entries are written by the database itself and cannot be edited or deleted by any user — update, delete and truncate are blocked at the database level.</span>
        </Alert>
      </div>
      <Card>
        <form method="get" className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <select name="action" defaultValue={action ?? ""} aria-label="Action" className={input}>
            <option value="">All actions</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
          </select>
          <select name="entity" defaultValue={entity ?? ""} aria-label="Entity" className={input}>
            <option value="">All entities</option>
            {ENTITIES.map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
          </select>
          <input name="actor" defaultValue={actor} placeholder="Actor email" aria-label="Actor email" className={input} />
          <input type="date" name="from" defaultValue={from} aria-label="From" className={input} />
          <input type="date" name="to" defaultValue={to} aria-label="To" className={input} />
          <div className="flex gap-2">
            <button className={btn.primary} type="submit">Filter</button>
            <Link className={btn.secondary} href="/audit-logs">Reset</Link>
          </div>
        </form>
        {error && <Alert tone="error">{error.message}</Alert>}
        {!data?.length ? (
          <EmptyState title="No audit entries match the filters" />
        ) : (
          <Table>
            <thead>
              <tr><th className={th}>#</th><th className={th}>When</th><th className={th}>Actor</th><th className={th}>Action</th><th className={th}>Entity</th><th className={th}>Details</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((a) => (
                <tr key={a.id}>
                  <td className={td + " font-mono text-xs text-slate-400"}>{a.id}</td>
                  <td className={td + " whitespace-nowrap text-xs"}>{dateTime(a.occurred_at)}</td>
                  <td className={td + " text-xs"}>{a.actor_email ?? <Badge tone="slate">{a.actor_label}</Badge>}</td>
                  <td className={td}><Badge tone={a.action.includes("fail") || a.action.includes("denied") || a.action === "reject" ? "red" : a.action === "verify" ? "green" : "navy"}>{a.action}</Badge></td>
                  <td className={td + " text-xs"}>
                    {humanize(a.entity)}
                    {a.entity_id && <p className="font-mono text-[10px] text-slate-400">{a.entity_id}</p>}
                  </td>
                  <td className={td + " text-xs"}>
                    {a.details && Object.keys(a.details).length > 0 ? (
                      <details>
                        <summary className="cursor-pointer text-navy-700">View</summary>
                        <pre className="mt-1 max-w-md overflow-auto rounded bg-slate-900 p-2 text-[10px] text-slate-100">{JSON.stringify(a.details, null, 2)}</pre>
                      </details>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} makeHref={href} />
      </Card>
    </>
  );
}
