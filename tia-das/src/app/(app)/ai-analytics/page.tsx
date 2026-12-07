import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Sparkles } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, periodQuery, resolvePeriod, todayManila } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { AiOutputSchema } from "@/lib/ai/gemini";
import { geminiConfig } from "@/lib/env";
import { dateTime } from "@/lib/format";
import { one } from "@/lib/lookups";
import { Alert, Badge, Card, EmptyState, PageHeader, Table, btn, td, th } from "@/components/ui";
import { PeriodFilter } from "@/components/PeriodFilter";
import { InsightList } from "@/components/InsightList";
import { AiAnalysisView } from "@/components/AiAnalysisView";
import { SubmitButton } from "@/components/SubmitButton";
import { HowComputed } from "@/components/HowComputed";
import { generateAiAnalysisAction } from "./actions";

export const metadata: Metadata = { title: "AI Analytics" };
export const maxDuration = 120;

export default async function AiAnalyticsPage({ searchParams }: PageProps<"/ai-analytics">) {
  await requireAdmin();
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const pq = periodQuery(period);
  const supabase = await createClient();
  const selectedId = one(sp.id);

  const [analytics, history, selected] = await Promise.all([
    getPeriodAnalytics(period),
    supabase.from("ai_insights").select("id, period_start, period_end, model, created_at, created_by").order("created_at", { ascending: false }).limit(15),
    selectedId && /^[0-9a-f-]{36}$/i.test(selectedId)
      ? supabase.from("ai_insights").select("*").eq("id", selectedId).maybeSingle()
      : supabase.from("ai_insights").select("*").eq("period_start", period.start).eq("period_end", period.end)
          .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const sel = selected.data;
  const parsed = sel ? AiOutputSchema.safeParse(sel.output) : null;
  const aiConfigured = Boolean(geminiConfig().apiKey);
  const error = one(sp.error);

  return (
    <>
      <PageHeader
        title="AI-Powered Tourism Impact Analytics"
        description="Gemini AI analyzes aggregated tourism statistics for the selected period to produce an impact assessment, insights, recommendations and a performance summary. Only aggregated, non-identifiable figures are sent to the AI service."
      />
      <div className="mb-4">
        <PeriodFilter current={period.key} start={period.start} end={period.end} grain={period.grain} maxDate={todayManila()} />
      </div>
      <div className="mb-4 space-y-3">
        {error && <Alert tone="error">{error}</Alert>}
        {!aiConfigured && (
          <Alert tone="warning" title="AI service not configured">
            Set <code>GEMINI_API_KEY</code> in the server environment to enable AI analysis. Rule-based insights below remain available.
          </Alert>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card
            title={
              <span className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-teal-brand" /> AI tourism impact analysis
              </span>
            }
            subtitle={
              sel
                ? `Period ${formatDate(sel.period_start)} – ${formatDate(sel.period_end)} · generated ${dateTime(sel.created_at)} · model ${sel.model}`
                : `Period ${period.label}`
            }
            actions={
              <form action={generateAiAnalysisAction.bind(null, pq)}>
                <SubmitButton className={btn.teal} pendingText="Analyzing…" icon={<Bot className="h-4 w-4" />}>
                  {sel ? "Regenerate" : "Generate analysis"}
                </SubmitButton>
              </form>
            }
          >
            {sel && parsed?.success ? (
              <>
                <AiAnalysisView output={parsed.data} />
                <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                  AI-generated text is decision support based on the recorded data listed below. Verify important figures against
                  source records before official use. Forecasts are never presented as confirmed results.
                </p>
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer font-medium text-slate-700">View the exact aggregated data sent to the AI</summary>
                  <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">
                    {JSON.stringify(sel.input_summary, null, 2)}
                  </pre>
                </details>
              </>
            ) : sel ? (
              <Alert tone="error">This saved analysis could not be read. Generate a new one.</Alert>
            ) : (
              <EmptyState title="No AI analysis for this period yet">
                Click <strong>Generate analysis</strong> to analyze {period.label}. This takes up to a minute.
              </EmptyState>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Rule-based insights" subtitle="Statistical checks — always available, no AI">
            <InsightList insights={analytics.insights} showRecommendations />
            <HowComputed title="How are these insights produced?">
              <p><strong>Rule-based insights</strong> compare the selected period with the previous one using fixed thresholds, for example: arrivals changing by 10% or more, revenue by 10%, employment by 5%, satisfaction below 3.5 / 5, waste diversion below 25%, or average visitors reaching 70% / 85% of a destination&apos;s daily capacity. Each insight shows the evidence it came from.</p>
              <p><strong>AI analysis</strong> sends only aggregated totals and indices to Google Gemini, never names or personal data, and checks the reply against a fixed format. You can view the exact data sent under each analysis.</p>
            </HowComputed>
          </Card>
          <Card title="Previous AI analyses">
            {history.data?.length ? (
              <Table>
                <thead>
                  <tr>
                    <th className={th}>Period</th>
                    <th className={th}>Generated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.data.map((h) => (
                    <tr key={h.id} className={h.id === sel?.id ? "bg-teal-50/60" : ""}>
                      <td className={td}>
                        <Link className="text-navy-700 underline-offset-2 hover:underline" href={`/ai-analytics?${pq}&id=${h.id}`}>
                          {formatDate(h.period_start)} – {formatDate(h.period_end)}
                        </Link>
                        {h.id === sel?.id && <Badge tone="teal">viewing</Badge>}
                      </td>
                      <td className={td + " text-xs text-slate-500"}>{dateTime(h.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <p className="text-sm text-slate-500">None yet.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
