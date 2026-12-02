import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cx } from "@/components/ui";

export function KpiCard({
  label,
  value,
  sub,
  change,
  changeLabel = "vs. previous period",
  icon,
  accent = "navy",
  invertChange = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  change?: number | null;
  changeLabel?: string;
  icon?: ReactNode;
  accent?: "navy" | "teal" | "sky" | "amber" | "violet" | "emerald";
  /** true when a decrease is good (e.g. waste) */
  invertChange?: boolean;
}) {
  const accents = {
    navy: "bg-navy-800/10 text-navy-800",
    teal: "bg-teal-100 text-teal-700",
    sky: "bg-sky-100 text-sky-700",
    amber: "bg-amber-100 text-amber-700",
    violet: "bg-violet-100 text-violet-700",
    emerald: "bg-emerald-100 text-emerald-700",
  };
  const has = change !== null && change !== undefined && Number.isFinite(change);
  const good = has && (invertChange ? change! < 0 : change! > 0);
  const flat = has && Math.abs(change!) < 0.5;
  return (
    <div className="print-avoid rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        {icon && <span className={cx("rounded-lg p-1.5", accents[accent])}>{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-navy-900">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        {has ? (
          <span
            className={cx(
              "inline-flex items-center gap-0.5 font-medium",
              flat ? "text-slate-500" : good ? "text-emerald-600" : "text-red-600",
            )}
          >
            {flat ? <Minus className="h-3 w-3" /> : change! > 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {change! > 0 ? "+" : ""}
            {change!.toFixed(1)}%
            <span className="font-normal text-slate-500">{changeLabel}</span>
          </span>
        ) : (
          <span className="text-slate-400">No comparison available</span>
        )}
      </div>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}
