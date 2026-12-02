/** Reporting period handling. Dates are ISO strings (YYYY-MM-DD) in the
 *  Asia/Manila calendar, computed with UTC arithmetic to avoid zone drift. */

export type Grain = "day" | "week" | "month" | "quarter" | "year";
export type PeriodKey = "daily" | "weekly" | "monthly" | "quarterly" | "annually" | "custom";

export type Period = {
  key: PeriodKey;
  grain: Grain;
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  label: string;
};

export const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "quarterly", label: "Quarterly" },
  { key: "annually", label: "Annually" },
  { key: "custom", label: "Custom range" },
];

export const GRAINS: Grain[] = ["day", "week", "month", "quarter", "year"];

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayManila(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
}

export function toDate(iso: string): Date {
  return new Date(iso + "T00:00:00Z");
}
export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}
export function addMonths(iso: string, n: number): string {
  const d = toDate(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toIso(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000);
}
export function isValidIso(s: unknown): s is string {
  return typeof s === "string" && ISO_RE.test(s) && !Number.isNaN(toDate(s).getTime()) && toIso(toDate(s)) === s;
}

/** Start of the bucket that contains `iso` (matches Postgres date_trunc). */
export function truncate(iso: string, grain: Grain): string {
  const d = toDate(iso);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (grain) {
    case "day":
      return iso;
    case "week": {
      const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
      return addDays(iso, -dow);
    }
    case "month":
      return toIso(new Date(Date.UTC(y, m, 1)));
    case "quarter":
      return toIso(new Date(Date.UTC(y, m - (m % 3), 1)));
    case "year":
      return toIso(new Date(Date.UTC(y, 0, 1)));
  }
}

export function nextBucket(iso: string, grain: Grain): string {
  switch (grain) {
    case "day":
      return addDays(iso, 1);
    case "week":
      return addDays(iso, 7);
    case "month":
      return addMonths(iso, 1);
    case "quarter":
      return addMonths(iso, 3);
    case "year":
      return addMonths(iso, 12);
  }
}

/** Every bucket start between start and end (inclusive), for gap-free charts. */
export function bucketRange(start: string, end: string, grain: Grain): string[] {
  const out: string[] = [];
  let b = truncate(start, grain);
  while (b <= end && out.length < 2000) {
    out.push(b);
    b = nextBucket(b, grain);
  }
  return out;
}

export function bucketLabel(iso: string, grain: Grain): string {
  const d = toDate(iso);
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const y = d.getUTCFullYear();
  switch (grain) {
    case "day":
      return `${mon} ${d.getUTCDate()}`;
    case "week":
      return `Wk ${mon} ${d.getUTCDate()}`;
    case "month":
      return `${mon} ${y}`;
    case "quarter":
      return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${y}`;
    case "year":
      return String(y);
  }
}

function autoGrain(start: string, end: string): Grain {
  const n = daysBetween(start, end);
  if (n <= 45) return "day";
  if (n <= 120) return "week";
  if (n <= 900) return "month";
  if (n <= 2200) return "quarter";
  return "year";
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Reads ?period=&start=&end=&grain= (defaults to the last 12 months). */
export function resolvePeriod(params: Params, fallback: PeriodKey = "monthly"): Period {
  const today = todayManila();
  const rawKey = one(params.period) as PeriodKey | undefined;
  const key: PeriodKey = PERIOD_OPTIONS.some((o) => o.key === rawKey) ? rawKey! : fallback;

  let grain: Grain;
  let start: string;
  let end = today;
  switch (key) {
    case "daily":
      grain = "day";
      start = addDays(today, -29);
      break;
    case "weekly":
      grain = "week";
      start = addDays(truncate(today, "week"), -7 * 11);
      break;
    case "quarterly":
      grain = "quarter";
      start = addMonths(truncate(today, "quarter"), -3 * 7);
      break;
    case "annually":
      grain = "year";
      start = addMonths(truncate(today, "year"), -12 * 4);
      break;
    case "custom": {
      const s = one(params.start);
      const e = one(params.end);
      start = isValidIso(s) ? s : addMonths(truncate(today, "month"), -11);
      end = isValidIso(e) ? e : today;
      if (end > today) end = today;
      if (start > end) [start, end] = [end, start];
      const g = one(params.grain) as Grain | undefined;
      grain = g && GRAINS.includes(g) ? g : autoGrain(start, end);
      break;
    }
    default:
      grain = "month";
      start = addMonths(truncate(today, "month"), -11);
  }

  const len = daysBetween(start, end);
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -len);
  return { key, grain, start, end, prevStart, prevEnd, label: `${formatDate(start)} – ${formatDate(end)}` };
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return toDate(iso.slice(0, 10)).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function periodQuery(p: Period): string {
  const q = new URLSearchParams({ period: p.key });
  if (p.key === "custom") {
    q.set("start", p.start);
    q.set("end", p.end);
    q.set("grain", p.grain);
  }
  return q.toString();
}
