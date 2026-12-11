import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import { isValidIso } from "@/lib/period";
import { one } from "@/lib/lookups";
import { Card, EmptyState, PageHeader, Pagination, StatusBadge, Table, btn, input, td, th } from "@/components/ui";

export const metadata: Metadata = { title: "Import Logs" };
const PAGE_SIZE = 30;
const STATUSES = ["accepted", "duplicate", "rejected", "error", "processing"];

export default async function ImportLogsPage({ searchParams }: PageProps<"/import-logs">) {
  await requireAdmin();
  const sp = await searchParams;
  const status = one(sp.status);
  const source = one(sp.source);
  const from = one(sp.from);
  const to = one(sp.to);
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const supabase = await createClient();
  const { data: sources } = await supabase.from("data_sources").select("id, name").order("name");
  let q = supabase.from("import_logs").select("*, source:data_sources(name, code)", { count: "exact" });
  if (status && STATUSES.includes(status)) q = q.eq("status", status);
  if (source && /^[0-9a-f-]{36}$/i.test(source)) q = q.eq("data_source_id", source);
  if (isValidIso(from)) q = q.gte("received_at", from);
  if (isValidIso(to)) q = q.lt("received_at", `${to}T23:59:59.999+08:00`);
  const { data, count } = await q.order("received_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const href = (p: number) => {
    const u = new URLSearchParams();
    Object.entries({ status, source, from, to, page: String(p) }).forEach(([k, v]) => v && u.set(k, v));
    return `/import-logs?${u.toString()}`;
  };

  return (
    <>
      <PageHeader title="Import Logs" description="Every event received from CONNECT-DAET subsystems through the ingestion API or a CSV upload, including rejected and duplicate rows." />
      <Card>
        <form method="get" className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select name="status" defaultValue={status ?? ""} aria-label="Status" className={input}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select name="source" defaultValue={source ?? ""} aria-label="Data source" className={input}>
            <option value="">All sources</option>
            {(sources ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="date" name="from" defaultValue={from} aria-label="From" className={input} />
          <input type="date" name="to" defaultValue={to} aria-label="To" className={input} />
          <div className="flex gap-2">
            <button className={btn.primary} type="submit">Filter</button>
            <Link className={btn.secondary} href="/import-logs">Reset</Link>
          </div>
        </form>
        {!data?.length ? (
          <EmptyState title="No import activity">Subsystem submissions will appear here once a source sends events through the API or a Data Encoder imports a CSV file.</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr><th className={th}>Received</th><th className={th}>Source</th><th className={th}>Event</th><th className={th}>Status</th><th className={th}>Message</th><th className={th}>Payload</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((l) => (
                <tr key={l.id}>
                  <td className={td + " whitespace-nowrap text-xs"}>{dateTime(l.received_at)}</td>
                  <td className={td}>{l.source?.name ?? <span className="text-slate-400">Unknown</span>}</td>
                  <td className={td + " text-xs"}>
                    <p className="font-mono">{l.event_id ?? "—"}</p>
                    <p className="text-slate-500">{l.event_type ?? ""}</p>
                  </td>
                  <td className={td}><StatusBadge value={l.status} /></td>
                  <td className={td + " max-w-xs text-xs"}>
                    {l.message}
                    {l.record_table && <p className="text-slate-500">→ {l.record_table}</p>}
                  </td>
                  <td className={td + " text-xs"}>
                    {l.payload ? (
                      <details>
                        <summary className="cursor-pointer text-navy-700">View</summary>
                        <pre className="mt-1 max-w-sm overflow-auto rounded bg-slate-900 p-2 text-[10px] text-slate-100">{JSON.stringify(l.payload, null, 2)}</pre>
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
