const nf0 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });

export const num = (v: number | null | undefined, digits = 0) =>
  v == null || Number.isNaN(v) ? "—" : (digits === 0 ? nf0 : digits === 1 ? nf1 : nf2).format(v);

export const peso = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "—" : "₱" + nf0.format(v));

/** Compact peso, e.g. ₱12.4M */
export function pesoCompact(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e9) return `₱${nf2.format(v / 1e9)}B`;
  if (a >= 1e6) return `₱${nf1.format(v / 1e6)}M`;
  if (a >= 1e3) return `₱${nf1.format(v / 1e3)}K`;
  return `₱${nf0.format(v)}`;
}

export function compact(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat("en-PH", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

export const pct = (v: number | null | undefined, digits = 1) =>
  v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export function humanize(s: string | null | undefined): string {
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
