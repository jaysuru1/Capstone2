import Link from "next/link";
import { CheckCircle2, CircleAlert } from "lucide-react";
import type { CompletenessRow } from "@/lib/analytics/extras";
import { formatDate } from "@/lib/period";
import { humanize } from "@/lib/format";

/** Which destinations have (not) submitted arrival records this month. */
export function ReportingCompleteness({ rows, monthLabel }: { rows: CompletenessRow[]; monthLabel: string }) {
  if (rows.length === 0) {
    return <p className="text-sm text-slate-500">No active destinations yet.</p>;
  }
  const reported = rows.filter((r) => r.reportsThisMonth > 0).length;
  const share = Math.round((reported / rows.length) * 100);

  return (
    <div>
      <div className="mb-3 flex items-end justify-between gap-3">
        <p className="text-sm text-slate-600">
          <strong className="text-2xl font-semibold text-navy-900">{reported}</strong>
          <span className="text-slate-500"> / {rows.length}</span> destinations reported arrivals in {monthLabel}
        </p>
        <span className="text-sm font-semibold text-navy-900">{share}%</span>
      </div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label="Reporting completeness">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${share}%` }} />
      </div>
      <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto pr-1 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              {r.reportsThisMonth > 0 ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Reported" />
              ) : (
                <CircleAlert className="h-4 w-4 shrink-0 text-amber-600" aria-label="Not yet reported" />
              )}
              <Link href={`/destinations/${r.id}`} className="truncate font-medium text-slate-800 hover:text-navy-900 hover:underline">
                {r.name}
              </Link>
              <span className="hidden text-xs text-slate-400 sm:inline">{humanize(r.category)}</span>
            </div>
            <span className="shrink-0 text-xs text-slate-500">
              {r.reportsThisMonth > 0
                ? `${r.reportsThisMonth} ${r.reportsThisMonth === 1 ? "record" : "records"}`
                : r.lastReport
                  ? `Last: ${formatDate(r.lastReport)}`
                  : "No report in 12 months"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
