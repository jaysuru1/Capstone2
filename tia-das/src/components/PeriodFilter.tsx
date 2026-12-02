"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, Loader2 } from "lucide-react";
import { PERIOD_OPTIONS, type Grain, type PeriodKey } from "@/lib/period";
import { btn, cx, input } from "@/components/ui";

export function PeriodFilter({
  current,
  start,
  end,
  grain,
  maxDate,
}: {
  current: PeriodKey;
  start: string;
  end: string;
  grain: Grain;
  maxDate: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [showCustom, setShowCustom] = useState(current === "custom");
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  const [g, setG] = useState<Grain>(grain);

  const go = (next: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    Object.entries(next).forEach(([k, v]) => (v === null ? q.delete(k) : q.set(k, v)));
    q.delete("page");
    startTransition(() => router.push(`${pathname}?${q.toString()}`));
  };

  return (
    <div className="no-print flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Reporting period">
        <CalendarRange className="ml-1 mr-1 h-4 w-4 text-slate-500" aria-hidden />
        {PERIOD_OPTIONS.map((o) => (
          <button
            key={o.key}
            type="button"
            aria-pressed={current === o.key}
            onClick={() => {
              if (o.key === "custom") setShowCustom(true);
              else {
                setShowCustom(false);
                go({ period: o.key, start: null, end: null, grain: null });
              }
            }}
            className={cx(
              "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              current === o.key || (o.key === "custom" && showCustom)
                ? "bg-navy-800 text-white"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            {o.label}
          </button>
        ))}
        {pending && <Loader2 className="ml-1 h-4 w-4 animate-spin text-slate-400" aria-label="Loading" />}
      </div>
      {showCustom && (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-slate-100 px-1 pt-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (s && e) go({ period: "custom", start: s, end: e, grain: g });
          }}
        >
          <label className="text-xs text-slate-600">
            From
            <input type="date" value={s} max={maxDate} onChange={(x) => setS(x.target.value)} className={input + " mt-0.5 py-1.5"} required />
          </label>
          <label className="text-xs text-slate-600">
            To
            <input type="date" value={e} max={maxDate} onChange={(x) => setE(x.target.value)} className={input + " mt-0.5 py-1.5"} required />
          </label>
          <label className="text-xs text-slate-600">
            Group by
            <select value={g} onChange={(x) => setG(x.target.value as Grain)} className={input + " mt-0.5 py-1.5"}>
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
              <option value="year">Year</option>
            </select>
          </label>
          <button type="submit" className={btn.primary + " py-1.5"}>
            Apply
          </button>
        </form>
      )}
    </div>
  );
}
