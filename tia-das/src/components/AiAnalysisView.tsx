import { Lightbulb, ListChecks, TriangleAlert } from "lucide-react";
import type { AiOutput } from "@/lib/ai/gemini";
import { Badge, StatusBadge, type Tone } from "@/components/ui";

const TREND_TONE: Record<string, Tone> = {
  increasing: "green",
  decreasing: "red",
  stable: "slate",
  concern: "amber",
  opportunity: "teal",
  insufficient_data: "slate",
};

export function AiAnalysisView({ output }: { output: AiOutput }) {
  return (
    <div className="space-y-6 text-sm">
      <section>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Tourism performance summary</h3>
        <p className="leading-relaxed text-slate-800">{output.performance_summary}</p>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Tourism impact analysis</h3>
        <div className="grid gap-3 md:grid-cols-2">
          {(["economic", "social", "environmental", "governance"] as const).map((k) => (
            <div key={k} className="print-avoid rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <p className="mb-1 font-semibold capitalize text-navy-900">{k} impact</p>
              <p className="leading-relaxed text-slate-700">{output.impact_analysis[k]}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
          <Lightbulb className="h-4 w-4" /> AI-generated insights
        </h3>
        <ul className="space-y-2">
          {output.insights.map((i, n) => (
            <li key={n} className="print-avoid rounded-lg border border-slate-200 p-3">
              <div className="mb-1 flex flex-wrap gap-1.5">
                <Badge tone="slate">{i.category}</Badge>
                <Badge tone={TREND_TONE[i.trend] ?? "slate"}>{i.trend.replace(/_/g, " ")}</Badge>
              </div>
              <p className="text-slate-800">{i.statement}</p>
              <p className="mt-1 text-xs text-slate-500">
                <span className="font-medium">Evidence:</span> {i.evidence}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
          <ListChecks className="h-4 w-4" /> AI recommendations
        </h3>
        <ol className="space-y-2">
          {output.recommendations.map((r, n) => (
            <li key={n} className="print-avoid rounded-lg border border-teal-200 bg-teal-50/40 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-navy-900">
                  {n + 1}. {r.title}
                </span>
                <StatusBadge value={r.priority} />
              </div>
              <p className="mt-1 text-slate-700">
                <span className="font-medium">Why:</span> {r.rationale}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                <span className="font-medium">Based on:</span> {r.based_on}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {output.data_limitations.length > 0 && (
        <section className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <h3 className="mb-1 flex items-center gap-2 font-semibold text-amber-900">
            <TriangleAlert className="h-4 w-4" /> Data limitations
          </h3>
          <ul className="list-disc space-y-0.5 pl-5 text-amber-900">
            {output.data_limitations.map((l, n) => (
              <li key={n}>{l}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
