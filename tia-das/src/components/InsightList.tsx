import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { Insight } from "@/lib/analytics/insights";
import { Badge, cx } from "@/components/ui";

const ICONS = {
  critical: [AlertOctagon, "text-red-600 bg-red-50"],
  warning: [AlertTriangle, "text-amber-600 bg-amber-50"],
  positive: [CheckCircle2, "text-emerald-600 bg-emerald-50"],
  info: [Info, "text-sky-600 bg-sky-50"],
} as const;

export function InsightList({ insights, limit, showRecommendations = true }: { insights: Insight[]; limit?: number; showRecommendations?: boolean }) {
  const list = limit ? insights.slice(0, limit) : insights;
  if (!list.length) return <p className="text-sm text-slate-500">No insights for this period.</p>;
  return (
    <ul className="space-y-3">
      {list.map((i) => {
        const [Icon, cls] = ICONS[i.severity];
        return (
          <li key={i.id} className="print-avoid flex gap-3">
            <span className={cx("mt-0.5 h-7 w-7 shrink-0 rounded-lg p-1.5", cls)}>
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 text-sm">
              <p className="font-medium text-slate-800">
                {i.title} <Badge tone="slate">{i.category}</Badge>
              </p>
              <p className="text-slate-600">{i.detail}</p>
              {showRecommendations && i.recommendation && (
                <p className="mt-1 text-teal-800">
                  <span className="font-medium">Recommendation:</span> {i.recommendation}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
