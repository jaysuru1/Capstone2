import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CircleAlert, MapPin, Settings2 } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { canManageAdmins } from "@/lib/roles";
import { todayManila } from "@/lib/period";
import { getArrivalOverview } from "@/lib/analytics/extras";
import { humanize, num } from "@/lib/format";
import { Alert, EmptyState, PageHeader, btn } from "@/components/ui";

export const metadata: Metadata = { title: "Destinations" };

export default async function DestinationsPage() {
  const admin = await requireAdmin();
  const overview = await getArrivalOverview(todayManila());
  const status = new Map(overview.completeness.map((c) => [c.id, c]));
  const grandTotal = overview.heatmap.reduce((s, h) => s + h.total, 0);

  return (
    <>
      <PageHeader
        title="Tourism Destinations"
        description="Open a destination to see its own arrivals, economic, social and environmental figures for the last 12 months."
        actions={canManageAdmins(admin.role) ? (
          <Link href="/data/destinations" className={btn.secondary}>
            <Settings2 className="h-4 w-4" /> Manage destinations
          </Link>
        ) : undefined}
      />
      {overview.error && <div className="mb-4"><Alert tone="warning">Some data could not be loaded: {overview.error}</Alert></div>}

      {overview.heatmap.length === 0 ? (
        <EmptyState title="No destinations yet">A Tourism Administrator can add destinations under Manage destinations.</EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {overview.heatmap.map((d) => {
            const c = status.get(d.id);
            const share = grandTotal > 0 ? (d.total / grandTotal) * 100 : 0;
            const reported = (c?.reportsThisMonth ?? 0) > 0;
            return (
              <Link
                key={d.id}
                href={`/destinations/${d.id}`}
                className="group flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-navy-700/40 hover:shadow"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-navy-900">{d.name}</h2>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3 w-3" aria-hidden /> {humanize(c?.category)}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-navy-900" aria-hidden />
                </div>
                <p className="mt-4 text-2xl font-semibold tabular-nums text-navy-900">{num(d.total)}</p>
                <p className="text-xs text-slate-500">arrivals in the last 12 months · {share.toFixed(1)}% of all</p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-navy-800" style={{ width: `${Math.min(100, share)}%` }} />
                </div>
                <p className={`mt-3 flex items-center gap-1.5 text-xs ${reported ? "text-emerald-700" : "text-amber-700"}`}>
                  {reported ? <CheckCircle2 className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
                  {reported ? `Reported this month (${c?.reportsThisMonth} ${c?.reportsThisMonth === 1 ? "record" : "records"})` : "No arrival report yet this month"}
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
