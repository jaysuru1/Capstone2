import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Plus, Search, Download } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { canVerify, canWrite } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { getModule, type FieldDef } from "@/lib/modules/definitions";
import { getDestinationOptions, one, sanitizeSearch } from "@/lib/lookups";
import { formatDate, isValidIso } from "@/lib/period";
import { num, peso } from "@/lib/format";
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, StatusBadge, Table, btn, input, td, th } from "@/components/ui";
import { RowActions } from "@/components/records/RowActions";

const PAGE_SIZE = 25;

export async function generateMetadata({ params }: PageProps<"/data/[module]">): Promise<Metadata> {
  const mod = getModule((await params).module);
  return { title: mod?.title ?? "Records" };
}

const SAVED_MESSAGES: Record<string, string> = {
  created: "Record created. It is pending verification by an administrator.",
  updated: "Record updated. Edited records return to pending review.",
  archived: "Record archived. It is excluded from analytics but kept for audit.",
  restored: "Record restored.",
  verified: "Record verified.",
  rejected: "Record rejected.",
};

/** Totals row: which columns are added up (sum) or averaged (avg) per module.
 *  Stocks such as jobs and scores are averaged; flows such as visitors,
 *  pesos and kilograms are summed. Governance indicators have different
 *  units, so they get no totals row. */
type TotalSpec = { agg: "sum" | "avg"; weight?: string };
const TOTALS: Partial<Record<string, Record<string, TotalSpec>>> = {
  arrivals: { local_count: { agg: "sum" }, foreign_count: { agg: "sum" }, total_count: { agg: "sum" } },
  economic: { visitor_spending: { agg: "sum" }, tourism_revenue: { agg: "sum" }, jobs_direct: { agg: "avg" } },
  social: {
    satisfaction_rating: { agg: "avg", weight: "respondents" },
    respondents: { agg: "sum" },
    community_participants: { agg: "sum" },
  },
  environmental: { waste_kg: { agg: "sum" }, waste_recycled_kg: { agg: "sum" }, cleanliness_score: { agg: "avg" } },
};

function cell(f: FieldDef, row: Record<string, unknown>) {
  const v = row[f.name];
  if (f.type === "destination") {
    const d = row.destination as { name: string } | null;
    return d?.name ?? <span className="text-slate-400">Municipality-wide</span>;
  }
  if (v === null || v === undefined || v === "") return <span className="text-slate-400">—</span>;
  if (f.type === "date") return formatDate(String(v));
  switch (f.format) {
    case "peso":
      return peso(Number(v));
    case "number":
      return num(Number(v));
    case "decimal":
      return num(Number(v), 2);
    case "rating":
      return `${Number(v).toFixed(2)} / 5`;
    case "percent":
      return `${num(Number(v), 1)}%`;
    case "badge":
      return <StatusBadge value={String(v)} />;
  }
  const s = String(v);
  return s.length > 60 ? s.slice(0, 60) + "…" : s;
}

export default async function ModuleListPage({ params, searchParams }: PageProps<"/data/[module]">) {
  const mod = getModule((await params).module);
  if (!mod) notFound();
  const admin = await requireAdmin();
  const sp = await searchParams;

  const q = sanitizeSearch(one(sp.q));
  const from = one(sp.from);
  const to = one(sp.to);
  const status = one(sp.status);
  const dest = one(sp.destination);
  const showArchived = one(sp.archived) === "1";
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const supabase = await createClient();
  const select = mod.hasDestination
    ? "*, destination:destinations(name), source:data_sources(name)"
    : "*";
  // Same filters for the page of rows and for the arrivals totals
  const filtered = (columns: string, count?: "exact") => {
    let qy = supabase.from(mod.table).select(columns, count ? { count } : undefined);
    qy = showArchived ? qy.not("archived_at", "is", null) : qy.is("archived_at", null);
    if (q && mod.searchFields.length) qy = qy.or(mod.searchFields.map((f) => `${f}.ilike.%${q}%`).join(","));
    if (mod.dateField && isValidIso(from)) qy = qy.gte(mod.dateField, from);
    if (mod.dateField && isValidIso(to)) qy = qy.lte(mod.dateField, to);
    if (mod.hasVerification && status && ["pending", "verified", "rejected"].includes(status)) qy = qy.eq("verification_status", status);
    if (mod.hasDestination && dest && /^[0-9a-f-]{36}$/i.test(dest)) qy = qy.eq("destination_id", dest);
    return qy;
  };
  let query = filtered(select, "exact");
  query = mod.dateField
    ? query.order(mod.dateField, { ascending: false }).order("created_at", { ascending: false })
    : query.order("name");
  const { data, count, error } = await query.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const rows = (data ?? []) as unknown as Record<string, unknown>[];

  // Totals of ALL records matching the filters (every page, not only this one)
  const totalSpec = TOTALS[mod.key];
  let totals: Record<string, number | null> | null = null;
  if (totalSpec && !error && (count ?? 0) > 0) {
    const specs = Object.entries(totalSpec);
    const cols = [...new Set(specs.flatMap(([k, sp2]) => (sp2.weight ? [k, sp2.weight] : [k])))];
    const acc: Record<string, { sum: number; w: number }> = Object.fromEntries(specs.map(([k]) => [k, { sum: 0, w: 0 }]));
    let ok = true;
    const BATCH = 1000;
    for (let start = 0; ; start += BATCH) {
      const { data: part, error: totErr } = await filtered(cols.join(", ")).order("id").range(start, start + BATCH - 1);
      if (totErr) { ok = false; break; }
      for (const r of (part ?? []) as unknown as Record<string, unknown>[]) {
        for (const [k, sp2] of specs) {
          const v = r[k];
          if (v === null || v === undefined || v === "") continue;
          const x = Number(v);
          if (!Number.isFinite(x)) continue;
          const w = sp2.agg === "avg" && sp2.weight ? Number(r[sp2.weight]) || 0 : 1;
          if (w <= 0) continue;
          acc[k].sum += x * w;
          acc[k].w += w;
        }
      }
      if (!part || part.length < BATCH) break;
    }
    if (ok) {
      totals = Object.fromEntries(
        specs.map(([k, sp2]) => [k, sp2.agg === "sum" ? acc[k].sum : acc[k].w > 0 ? acc[k].sum / acc[k].w : null]),
      );
    }
  }
  const totalCell = (f: FieldDef) => {
    const sp2 = totalSpec?.[f.name];
    if (!sp2 || !totals) return "";
    const v = totals[f.name];
    if (v === null || v === undefined) return "—";
    const shown = cell(f, { [f.name]: v });
    return sp2.agg === "avg" ? <>{shown} <span className="text-xs font-normal text-slate-500">avg</span></> : shown;
  };
  const destinations = mod.hasDestination ? await getDestinationOptions(true) : [];

  const listFields = mod.fields.filter((f) => f.list);
  const writable = (mod.writeRoles as string[]).includes(admin.role);
  const verifier = canVerify(admin.role);

  const qs = (over: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const base: Record<string, string | undefined> = {
      q: q || undefined, from, to, status, destination: dest, archived: showArchived ? "1" : undefined, page: String(page),
    };
    Object.entries({ ...base, ...over }).forEach(([k, v]) => v && u.set(k, v));
    return `/data/${mod.key}?${u.toString()}`;
  };
  const currentUrl = qs({});
  const saved = one(sp.saved);
  const errMsg = one(sp.error);

  return (
    <>
      <PageHeader
        title={mod.title}
        description={mod.description}
        actions={
          <>
            {mod.key !== "destinations" && (
              <Link
                className={btn.secondary}
                href={`/api/reports/export?category=${mod.key}${isValidIso(from) ? `&start=${from}` : ""}${isValidIso(to) ? `&end=${to}` : ""}`}
                prefetch={false}
              >
                <Download className="h-4 w-4" /> Export CSV
              </Link>
            )}
            {writable && canWrite(admin.role) && (
              <Link className={btn.primary} href={`/data/${mod.key}/new`}>
                <Plus className="h-4 w-4" /> Add {mod.singular}
              </Link>
            )}
          </>
        }
      />

      <div className="space-y-3">
        {saved && SAVED_MESSAGES[saved] && <Alert tone="success">{SAVED_MESSAGES[saved]}</Alert>}
        {errMsg && <Alert tone="error">{errMsg}</Alert>}
        {error && <Alert tone="error" title="Could not load records">{error.message}</Alert>}
      </div>

      <Card className="mt-2">
        <form className="no-print mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6" method="get">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
            <input name="q" defaultValue={q} placeholder="Search notes and text…" aria-label="Search" className={input + " pl-9"} />
          </div>
          {mod.dateField && (
            <>
              <input type="date" name="from" defaultValue={from} aria-label="From date" className={input} />
              <input type="date" name="to" defaultValue={to} aria-label="To date" className={input} />
            </>
          )}
          {mod.hasDestination && (
            <select name="destination" defaultValue={dest ?? ""} aria-label="Destination" className={input}>
              <option value="">All destinations</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          {mod.hasVerification && (
            <select name="status" defaultValue={status ?? ""} aria-label="Verification status" className={input}>
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          )}
          <div className="flex items-center gap-3 lg:col-span-6">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" name="archived" value="1" defaultChecked={showArchived} className="h-4 w-4 rounded border-slate-300" />
              Show archived records only
            </label>
            <div className="ml-auto flex gap-2">
              <Link href={`/data/${mod.key}`} className={btn.secondary}>
                Reset
              </Link>
              <button className={btn.primary} type="submit">
                Apply filters
              </button>
            </div>
          </div>
        </form>

        {rows.length === 0 ? (
          <EmptyState title={showArchived ? "No archived records" : "No records found"}>
            {q || from || to || status || dest ? "Try changing the filters." : `No ${mod.singular}s have been recorded yet.`}
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                {listFields.map((f) => (
                  <th key={f.name} className={th}>
                    {f.label.replace(/\s*\(.*\)$/, "")}
                  </th>
                ))}
                {mod.key === "arrivals" && <th className={th}>Total</th>}
                {mod.hasVerification && <th className={th}>Review</th>}
                {mod.hasDestination && <th className={th}>Source</th>}
                <th className={th + " no-print"}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={String(r.id)} className="hover:bg-slate-50/60">
                  {listFields.map((f, i) => (
                    <td key={f.name} className={td}>
                      {cell(f, r)}
                      {i === 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {Boolean(r.archived_at) && <Badge tone="slate">Archived: {String(r.archive_reason ?? "")}</Badge>}
                        </div>
                      )}
                    </td>
                  ))}
                  {mod.key === "arrivals" && <td className={td + " font-medium"}>{num(Number(r.total_count))}</td>}
                  {mod.hasVerification && (
                    <td className={td}>
                      <StatusBadge value={String(r.verification_status)} />
                      {r.verification_note ? (
                        <p className="mt-1 max-w-[180px] text-[11px] text-slate-500">{String(r.verification_note)}</p>
                      ) : null}
                    </td>
                  )}
                  {mod.hasDestination && (
                    <td className={td + " text-xs text-slate-500"}>{(r.source as { name: string } | null)?.name ?? "—"}</td>
                  )}
                  <td className={td + " no-print"}>
                    <RowActions
                      moduleKey={mod.key}
                      id={String(r.id)}
                      archived={Boolean(r.archived_at)}
                      status={r.verification_status as string | undefined}
                      canWrite={writable}
                      canVerify={verifier}
                      hasVerification={mod.hasVerification}
                      returnTo={currentUrl}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold text-navy-900">
                  {listFields.map((f, i) => (
                    <td key={f.name} className={td + " font-semibold text-slate-900"}>
                      {i === 0 ? `Total (${num(count ?? 0)} ${(count ?? 0) === 1 ? "record" : "records"})` : totalCell(f)}
                    </td>
                  ))}
                  {mod.key === "arrivals" && <td className={td + " font-bold text-slate-900"}>{num(totals.total_count)}</td>}
                  {mod.hasVerification && <td className={td} />}
                  {mod.hasDestination && <td className={td} />}
                  <td className={td + " no-print"} />
                </tr>
              </tfoot>
            )}
          </Table>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} makeHref={(p) => qs({ page: String(p) })} />
      </Card>
    </>
  );
}
