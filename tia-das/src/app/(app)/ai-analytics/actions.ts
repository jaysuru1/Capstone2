"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { periodQuery, resolvePeriod } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { buildAiInput } from "@/lib/ai/input";
import { AiNotConfiguredError, generateTourismAnalysis } from "@/lib/ai/gemini";

export async function generateAiAnalysisAction(query: string) {
  const params = Object.fromEntries(new URLSearchParams(query).entries());
  const period = resolvePeriod(params);
  const back = `/ai-analytics?${periodQuery(period)}`;

  const admin = await checkAdmin();
  if (typeof admin === "string") redirect(`${back}&error=${encodeURIComponent(admin)}`);

  const supabase = await createClient();
  const analytics = await getPeriodAnalytics(period);
  const s = analytics.snap;
  if (s.arrivals.records + s.economic.records + s.social.records + s.environment.records === 0) {
    redirect(`${back}&error=${encodeURIComponent("There are no tourism records in this period. AI analysis requires recorded data and will not generate figures on its own.")}`);
  }

  const input = buildAiInput(period, analytics);
  let newId: string | null = null;
  let failure: string | null = null;
  try {
    const { output, model } = await generateTourismAnalysis(input);
    const { data, error } = await supabase
      .from("ai_insights")
      .insert({ period_start: period.start, period_end: period.end, model, input_summary: input, output })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    newId = data.id;
    await logEvent(supabase, "ai_analysis_generated", "ai_insights", newId, { period_start: period.start, period_end: period.end, model });
  } catch (e) {
    failure =
      e instanceof AiNotConfiguredError
        ? "AI analysis is not configured. Set GEMINI_API_KEY on the server (see README)."
        : `AI analysis failed. ${e instanceof Error ? e.message : "Unknown error."}`;
    await logEvent(supabase, "ai_analysis_failed", "ai_insights", null, { period_start: period.start, period_end: period.end, error: failure.slice(0, 300) });
  }
  revalidatePath("/ai-analytics");
  if (failure) redirect(`${back}&error=${encodeURIComponent(failure)}`);
  redirect(`${back}&id=${newId}`);
}
