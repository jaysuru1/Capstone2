import type { Metadata } from "next";
import Link from "next/link";
import { Save } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { FORECAST_METRICS, loadMonthlySeries, type ForecastMetric } from "@/lib/analytics/monthly";
import { forecastMonthly, MIN_MONTHS, SEASONAL_MONTHS } from "@/lib/analytics/forecast";
import { bucketLabel } from "@/lib/period";
import { dateTime, num, peso } from "@/lib/format";
import { one } from "@/lib/lookups";
import { Alert, Badge, Card, EmptyState, PageHeader, Table, btn, cx, td, th } from "@/components/ui";
import { ForecastChart } from "@/components/charts/Charts";
import { SubmitButton } from "@/components/SubmitButton";
import { HowComputed } from "@/components/HowComputed";
import { saveForecastAction } from "./actions";

export const metadata: Metadata = { title: "Forecasting" };

export default async function ForecastingPage({ searchParams }: PageProps<"/forecasting">) {
  await requireAdmin();
  const sp = await searchParams;
  const metricRaw = one(sp.metric) ?? "arrivals_total";
  const metric = (metricRaw in FORECAST_METRICS ? metricRaw : "arrivals_total") as ForecastMetric;
  const horizonRaw = Number(one(sp.horizon));
  const horizon = [3, 6, 12].includes(horizonRaw) ? horizonRaw : 6;
  const m = FORECAST_METRICS[metric];
  const fmtValue = (v: number) => (m.format === "peso" ? peso(v) : m.format === "kg" ? `${num(v)} kg` : num(v));

  const supabase = await createClient();
  const [{ series, error }, saved] = await Promise.all([
    loadMonthlySeries(supabase, metric),
    supabase.from("forecasts").select("id, metric, method, horizon_months, history_months, created_at, accuracy").order("created_at", { ascending: false }).limit(10),
  ]);
  const result = forecastMonthly(series, horizon);

  const chartData = result.ok
    ? [
        ...result.history.map((p, i) => ({
          label: bucketLabel(p.month, "month"),
          actual: p.value,
          fitted: Math.round(result.fitted[i].value),
          forecast: i === result.history.length - 1 ? p.value : null,
          band: null as [number, number] | null,
        })),
        ...result.points.map((p) => ({
          label: bucketLabel(p.month, "month") + " (proj.)",
          actual: null,
          fitted: null,
          forecast: Math.round(p.value),
          band: [Math.round(p.lower), Math.round(p.upper)] as [number, number],
        })),
      ]
    : [];

  return (
    <>
      <PageHeader
        title="Tourism Trend Forecasting"
        description="Short-term projections from recorded monthly data. Projected values are estimates for planning only — they are not confirmed results."
      />
      <div className="mb-4 space-y-3">
        {one(sp.error) && <Alert tone="error">{one(sp.error)}</Alert>}
        {one(sp.saved) && <Alert tone="success">Forecast saved to the forecast records.</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
      </div>

      <Card className="mb-4">
        <form className="no-print flex flex-wrap items-end gap-3" method="get">
          <label className="text-sm text-slate-700">
            Indicator
            <select name="metric" defaultValue={metric} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {Object.entries(FORECAST_METRICS).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </label>
          <fieldset className="text-sm text-slate-700">
            <legend>Forecast horizon</legend>
            <div className="mt-1 flex gap-1">
              {[3, 6, 12].map((h) => (
                <Link key={h} href={`/forecasting?metric=${metric}&horizon=${h}`}
                  className={cx("rounded-lg px-3 py-2 text-xs font-medium", h === horizon ? "bg-navy-800 text-white" : "border border-slate-300 bg-white text-slate-700")}>
                  {h} months
                </Link>
              ))}
            </div>
          </fieldset>
          <input type="hidden" name="horizon" value={horizon} />
          <button className={btn.primary} type="submit">Show forecast</button>
        </form>
      </Card>

      {!result.ok ? (
        <Card title={m.label}>
          <EmptyState title="Insufficient data for a reliable forecast">{result.reason}</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2" title={`${m.label}: ${horizon}-month projection`}
            subtitle={`${result.method} · based on ${result.history.length} complete months`}
            actions={
              <form action={saveForecastAction.bind(null, metric, horizon)}>
                <SubmitButton className={btn.small} pendingText="Saving…" icon={<Save className="h-3.5 w-3.5" />}>Save forecast</SubmitButton>
              </form>
            }>
            <ForecastChart data={chartData} format={m.format} />
            <p className="mt-2 text-xs text-slate-500">
              Dashed amber line and shaded band = <strong>PROJECTED</strong> values with an approximate 95% interval. Solid line = recorded data.
            </p>
          </Card>
          <Card title="Projected values" subtitle="Not confirmed results">
            <Table>
              <thead>
                <tr><th className={th}>Month</th><th className={th}>Projection</th><th className={th}>Range (≈95%)</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.points.map((p) => (
                  <tr key={p.month}>
                    <td className={td}>{bucketLabel(p.month, "month")} <Badge tone="amber">projected</Badge></td>
                    <td className={td + " font-medium"}>{fmtValue(p.value)}</td>
                    <td className={td + " text-xs text-slate-500"}>{fmtValue(p.lower)} – {fmtValue(p.upper)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <dl className="mt-4 space-y-1 text-xs text-slate-600">
              <div className="flex justify-between"><dt>Back-test error (MAPE, last 3 months)</dt><dd className="font-medium">{result.mape === null ? "n/a (needs ≥ 12 months)" : `${result.mape.toFixed(1)}%`}</dd></div>
              <div className="flex justify-between"><dt>Seasonality modeled</dt><dd className="font-medium">{result.seasonal ? "Yes" : `No (needs ≥ ${SEASONAL_MONTHS} months)`}</dd></div>
              <div className="flex justify-between"><dt>Months with no data in history</dt><dd className="font-medium">{result.missingMonths}</dd></div>
            </dl>
            {result.missingMonths > 0 && (
              <div className="mt-3"><Alert tone="warning">Some months have no records; the projection may be less reliable.</Alert></div>
            )}
            <HowComputed title="How is the forecast made?">
              <p>The system adds up each complete month of recorded data, then picks a method by how much history exists:</p>
              <ul className="list-disc space-y-1 pl-4">
                <li><strong>Fewer than {MIN_MONTHS} months:</strong> no forecast, because the result would not be reliable.</li>
                <li><strong>{MIN_MONTHS}–{SEASONAL_MONTHS - 1} months:</strong> a straight-line trend fitted by ordinary least squares.</li>
                <li><strong>{SEASONAL_MONTHS} months or more:</strong> the trend multiplied by a seasonal index for each calendar month (classical multiplicative decomposition), so peak months like summer are reflected.</li>
              </ul>
              <p>The shaded band is an approximate 95% prediction interval based on how far past data strayed from the fitted line. <strong>MAPE</strong> (mean absolute percentage error) shows the average size of those misses; lower is better.</p>
              <p>Forecasts are projections for planning, never confirmed results.</p>
            </HowComputed>
          </Card>
        </div>
      )}

      <Card className="mt-4" title="Saved forecasts" subtitle={`Minimum history: ${MIN_MONTHS} complete months`}>
        {saved.data?.length ? (
          <Table>
            <thead>
              <tr><th className={th}>Saved</th><th className={th}>Indicator</th><th className={th}>Horizon</th><th className={th}>History</th><th className={th}>Method</th><th className={th}>MAPE</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {saved.data.map((f) => (
                <tr key={f.id}>
                  <td className={td}>{dateTime(f.created_at)}</td>
                  <td className={td}>{FORECAST_METRICS[f.metric as ForecastMetric]?.label ?? f.metric}</td>
                  <td className={td}>{f.horizon_months} mo.</td>
                  <td className={td}>{f.history_months} mo.</td>
                  <td className={td + " text-xs"}>{f.method}</td>
                  <td className={td}>{f.accuracy?.mape_pct != null ? `${Number(f.accuracy.mape_pct).toFixed(1)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p className="text-sm text-slate-500">No forecasts saved yet.</p>
        )}
      </Card>
    </>
  );
}
