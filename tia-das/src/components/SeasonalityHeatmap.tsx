import Link from "next/link";
import type { HeatmapRow } from "@/lib/analytics/extras";
import { num } from "@/lib/format";

/** Months x destinations grid; darker cells mean more tourist arrivals. */
export function SeasonalityHeatmap({
  rows,
  monthLabels,
  monthTotals,
  max,
}: {
  rows: HeatmapRow[];
  monthLabels: string[];
  monthTotals: number[];
  max: number;
}) {
  if (rows.length === 0 || max <= 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500">
        No arrival records in the last 12 months.
      </div>
    );
  }
  // Square-root scale so small destinations still show some colour
  const alpha = (v: number) => (v <= 0 ? 0 : 0.08 + 0.92 * Math.sqrt(v / max));
  const peakIndex = monthTotals.indexOf(Math.max(...monthTotals));

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-0.5 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 bg-white px-2 py-1 text-left font-semibold text-slate-600">Destination</th>
              {monthLabels.map((m, i) => (
                <th key={m} className={`px-1 py-1 text-center font-medium ${i === peakIndex ? "text-navy-900" : "text-slate-500"}`}>
                  {m.split(" ")[0]}
                  <span className="block text-[10px] font-normal text-slate-400">{m.split(" ")[1]}</span>
                </th>
              ))}
              <th className="px-2 py-1 text-right font-semibold text-slate-600">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="sticky left-0 max-w-[180px] truncate bg-white px-2 py-1 text-left font-medium text-slate-700">
                  <Link href={`/destinations/${r.id}`} className="hover:underline">{r.name}</Link>
                </th>
                {r.values.map((v, i) => {
                  const a = alpha(v);
                  return (
                    <td
                      key={i}
                      title={`${r.name} · ${monthLabels[i]}: ${num(v)} arrivals`}
                      className="h-8 min-w-[44px] rounded text-center tabular-nums"
                      style={{ backgroundColor: a > 0 ? `rgba(19, 49, 92, ${a.toFixed(3)})` : "#f8fafc", color: a > 0.5 ? "#fff" : "#334155" }}
                    >
                      {v > 0 ? compactCell(v) : ""}
                    </td>
                  );
                })}
                <td className="px-2 py-1 text-right font-semibold tabular-nums text-slate-800">{num(r.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="sticky left-0 bg-white px-2 py-1 text-left font-semibold text-slate-700">All destinations</th>
              {monthTotals.map((t, i) => (
                <td key={i} className={`px-1 py-1 text-center font-semibold tabular-nums ${i === peakIndex ? "text-navy-900" : "text-slate-600"}`}>
                  {t > 0 ? compactCell(t) : "—"}
                </td>
              ))}
              <td className="px-2 py-1 text-right font-bold tabular-nums text-navy-900">{num(monthTotals.reduce((s, v) => s + v, 0))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          Busiest month: <strong className="text-slate-700">{monthLabels[peakIndex]}</strong> ({num(monthTotals[peakIndex])} arrivals). The current month may be incomplete.
        </span>
        <span className="flex items-center gap-1.5">
          Fewer
          <span className="inline-flex overflow-hidden rounded">
            {[0.1, 0.3, 0.5, 0.75, 1].map((a) => (
              <span key={a} className="h-3 w-5" style={{ backgroundColor: `rgba(19, 49, 92, ${a})` }} />
            ))}
          </span>
          More
        </span>
      </div>
    </div>
  );
}

function compactCell(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${Math.round(v / 1000)}K`;
  if (v >= 1_000) return `${(v / 1000).toFixed(1)}K`;
  return String(Math.round(v));
}
