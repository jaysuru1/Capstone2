"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { FORECAST_METRICS, loadMonthlySeries, type ForecastMetric } from "@/lib/analytics/monthly";
import { forecastMonthly } from "@/lib/analytics/forecast";

export async function saveForecastAction(metric: string, horizon: number) {
  const back = `/forecasting?metric=${encodeURIComponent(metric)}&horizon=${horizon}`;
  if (!(metric in FORECAST_METRICS) || ![3, 6, 12].includes(horizon)) redirect(`${back}&error=Invalid+forecast+request`);
  const admin = await checkAdmin();
  if (typeof admin === "string") redirect(`${back}&error=${encodeURIComponent(admin)}`);

  const supabase = await createClient();
  const { series, start, end } = await loadMonthlySeries(supabase, metric as ForecastMetric);
  const result = forecastMonthly(series, horizon);
  if (!result.ok) redirect(`${back}&error=${encodeURIComponent(result.reason)}`);

  const { data, error } = await supabase
    .from("forecasts")
    .insert({
      metric,
      method: result.method,
      horizon_months: horizon,
      history_months: result.history.length,
      history_start: start,
      history_end: end,
      points: result.points,
      accuracy: { mape_pct: result.mape, missing_months: result.missingMonths },
    })
    .select("id")
    .single();
  if (error) redirect(`${back}&error=${encodeURIComponent(error.message)}`);
  await logEvent(supabase, "forecast_saved", "forecasts", data.id, { metric, horizon });
  revalidatePath("/forecasting");
  redirect(`${back}&saved=1`);
}
