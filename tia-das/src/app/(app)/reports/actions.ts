"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { GRAINS, isValidIso, resolvePeriod, type Grain } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { REPORT_CATEGORIES, type ReportCategory } from "./categories";

export async function generateReportAction(form: FormData) {
  const category = String(form.get("category") ?? "") as ReportCategory;
  const start = String(form.get("start") ?? "");
  const end = String(form.get("end") ?? "");
  const grainRaw = String(form.get("grain") ?? "month") as Grain;
  const grain = GRAINS.includes(grainRaw) ? grainRaw : "month";

  if (!REPORT_CATEGORIES.some((c) => c.key === category)) redirect("/reports?error=Choose+a+report+category");
  if (!isValidIso(start) || !isValidIso(end) || start > end) redirect("/reports?error=Choose+a+valid+date+range");

  const admin = await checkAdmin();
  if (typeof admin === "string") redirect(`/reports?error=${encodeURIComponent(admin)}`);

  const period = resolvePeriod({ period: "custom", start, end, grain });
  const supabase = await createClient();
  const { snap } = await getPeriodAnalytics(period);
  const { data, error } = await supabase
    .from("analytics_summaries")
    .insert({
      report_category: category === "ai" ? "ai" : category,
      period_start: period.start,
      period_end: period.end,
      granularity: period.grain,
      metrics: snap,
    })
    .select("id")
    .single();
  if (error) redirect(`/reports?error=${encodeURIComponent(error.message)}`);
  await logEvent(supabase, "report_generated", "analytics_summaries", data.id, { category, start: period.start, end: period.end });

  const q = new URLSearchParams({ category, start: period.start, end: period.end, grain: period.grain, run: data.id });
  redirect(`/reports?${q.toString()}`);
}
