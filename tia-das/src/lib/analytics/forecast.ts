/**
 * Short-term monthly forecasting.
 *  - < 6 complete months  : no forecast (insufficient data)
 *  - 6–23 months          : ordinary least-squares linear trend
 *  - ≥ 24 months          : linear trend × monthly seasonal index
 *    (classical multiplicative decomposition)
 * Prediction intervals use the residual standard error (≈95%).
 * Forecasts are projections, never confirmed results.
 */
import { addMonths, toDate } from "@/lib/period";

export type SeriesPoint = { month: string; value: number };
export type ForecastPoint = { month: string; value: number; lower: number; upper: number };
export type ForecastResult =
  | { ok: false; reason: string; history: SeriesPoint[] }
  | {
      ok: true;
      method: string;
      history: SeriesPoint[];
      fitted: SeriesPoint[];
      points: ForecastPoint[];
      mape: number | null;
      missingMonths: number;
      seasonal: boolean;
    };

export const MIN_MONTHS = 6;
export const SEASONAL_MONTHS = 24;

const monthIndex = (iso: string) => {
  const d = toDate(iso);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

function ols(xs: number[], ys: number[]) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

type Model = { predict: (t: number, calMonth: number) => number; seasonal: boolean };

function fit(history: SeriesPoint[]): Model {
  const t0 = monthIndex(history[0].month);
  const xs = history.map((p) => monthIndex(p.month) - t0);
  const ys = history.map((p) => p.value);
  const { slope, intercept } = ols(xs, ys);
  const trend = (t: number) => intercept + slope * t;

  if (history.length < SEASONAL_MONTHS) {
    return { predict: (t) => trend(t), seasonal: false };
  }
  // multiplicative seasonal indices by calendar month
  const ratios: number[][] = Array.from({ length: 12 }, () => []);
  history.forEach((p, i) => {
    const tv = trend(xs[i]);
    if (tv > 0) ratios[toDate(p.month).getUTCMonth()].push(p.value / tv);
  });
  let idx = ratios.map((r) => (r.length ? r.reduce((a, b) => a + b, 0) / r.length : 1));
  const meanIdx = idx.reduce((a, b) => a + b, 0) / 12;
  idx = idx.map((v) => v / meanIdx); // normalize so indices average 1
  return { predict: (t, m) => trend(t) * idx[m], seasonal: true };
}

export function forecastMonthly(series: SeriesPoint[], horizon: number): ForecastResult {
  const history = [...series].sort((a, b) => a.month.localeCompare(b.month));
  if (history.length < MIN_MONTHS) {
    return {
      ok: false,
      history,
      reason: `Not enough historical data to generate a reliable forecast. At least ${MIN_MONTHS} complete months of records are needed; ${history.length} available.`,
    };
  }
  const span = monthIndex(history[history.length - 1].month) - monthIndex(history[0].month) + 1;
  const missingMonths = span - history.length;

  const model = fit(history);
  const t0 = monthIndex(history[0].month);
  const fitted = history.map((p) => ({
    month: p.month,
    value: Math.max(0, model.predict(monthIndex(p.month) - t0, toDate(p.month).getUTCMonth())),
  }));
  const resid = history.map((p, i) => p.value - fitted[i].value);
  const dof = Math.max(1, history.length - (model.seasonal ? 13 : 2));
  const se = Math.sqrt(resid.reduce((a, r) => a + r * r, 0) / dof);

  const last = history[history.length - 1].month;
  const points: ForecastPoint[] = [];
  for (let h = 1; h <= horizon; h++) {
    const month = addMonths(last, h);
    const v = Math.max(0, model.predict(monthIndex(month) - t0, toDate(month).getUTCMonth()));
    const band = 1.96 * se * Math.sqrt(1 + h / history.length);
    points.push({ month, value: v, lower: Math.max(0, v - band), upper: v + band });
  }

  // Back-test: hold out the last 3 months when there is enough history
  let mape: number | null = null;
  if (history.length >= MIN_MONTHS + 6) {
    const train = history.slice(0, -3);
    const test = history.slice(-3);
    const m2 = fit(train);
    const tt0 = monthIndex(train[0].month);
    const errs = test
      .filter((p) => p.value > 0)
      .map((p) => Math.abs(p.value - m2.predict(monthIndex(p.month) - tt0, toDate(p.month).getUTCMonth())) / p.value);
    if (errs.length) mape = (errs.reduce((a, b) => a + b, 0) / errs.length) * 100;
  }

  return {
    ok: true,
    method: model.seasonal
      ? "Linear trend × monthly seasonal index (multiplicative decomposition)"
      : "Linear trend (ordinary least squares)",
    history,
    fitted,
    points,
    mape,
    missingMonths,
    seasonal: model.seasonal,
  };
}
