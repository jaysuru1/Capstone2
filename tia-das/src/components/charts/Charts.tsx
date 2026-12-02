"use client";

import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

export type ValueFormat = "number" | "peso" | "rating" | "percent" | "kg" | "index";

const fmt = (f: ValueFormat, compact = false) => (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  if (v === null || v === undefined || Number.isNaN(n)) return "—";
  const nf = new Intl.NumberFormat("en-PH", compact ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: 2 });
  switch (f) {
    case "peso":
      return "₱" + nf.format(n);
    case "rating":
      return n.toFixed(2);
    case "percent":
      return nf.format(n) + "%";
    case "kg":
      return nf.format(n) + " kg";
    default:
      return nf.format(n);
  }
};

export const COLORS = {
  navy: "#13315c",
  teal: "#0d9488",
  sky: "#38bdf8",
  amber: "#d97706",
  violet: "#7c3aed",
  red: "#dc2626",
  slate: "#94a3b8",
};

export type SeriesDef = {
  key: string;
  label: string;
  color: string;
  type?: "line" | "bar" | "area";
  stack?: string;
  axis?: "left" | "right";
  dashed?: boolean;
};

const axisStyle = { fontSize: 11, fill: "#64748b" };

function Empty({ height, message }: { height: number; message: string }) {
  return (
    <div style={{ height }} className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500">
      {message}
    </div>
  );
}

export function TimeSeriesChart({
  data,
  series,
  format = "number",
  rightFormat,
  height = 260,
  emptyMessage = "No data recorded for this period.",
  yDomain,
}: {
  data: Record<string, string | number | null>[];
  series: SeriesDef[];
  format?: ValueFormat;
  rightFormat?: ValueFormat;
  height?: number;
  emptyMessage?: string;
  yDomain?: [number, number];
}) {
  const hasData = data.some((d) => series.some((s) => d[s.key] !== null && d[s.key] !== undefined));
  if (!hasData) return <Empty height={height} message={emptyMessage} />;
  const hasRight = series.some((s) => s.axis === "right");
  return (
    <div role="img" aria-label={`Chart of ${series.map((s) => s.label).join(", ")}`}>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: hasRight ? 4 : 12, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} minTickGap={16} />
          <YAxis yAxisId="left" tick={axisStyle} tickLine={false} axisLine={false} tickFormatter={fmt(format, true)} width={64} domain={yDomain} />
          {hasRight && (
            <YAxis yAxisId="right" orientation="right" tick={axisStyle} tickLine={false} axisLine={false} tickFormatter={fmt(rightFormat ?? format, true)} width={56} />
          )}
          <Tooltip
            formatter={(value, name, item) => {
              const s = series.find((x) => x.label === name || x.key === item?.dataKey);
              return [fmt(s?.axis === "right" ? rightFormat ?? format : format)(value), name];
            }}
            contentStyle={{ borderRadius: 8, borderColor: "#e2e8f0", fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
          {series.map((s) => {
            const common = { dataKey: s.key, name: s.label, yAxisId: s.axis ?? "left", isAnimationActive: false } as const;
            if (s.type === "bar")
              return <Bar key={s.key} {...common} fill={s.color} stackId={s.stack} radius={s.stack ? 0 : [3, 3, 0, 0]} maxBarSize={36} />;
            if (s.type === "area")
              return <Area key={s.key} {...common} type="monotone" stroke={s.color} fill={s.color} fillOpacity={0.15} stackId={s.stack} strokeWidth={2} connectNulls />;
            return (
              <Line key={s.key} {...common} type="monotone" stroke={s.color} strokeWidth={2} dot={data.length <= 16 ? { r: 2.5 } : false}
                strokeDasharray={s.dashed ? "5 4" : undefined} connectNulls />
            );
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ForecastChart({
  data,
  format = "number",
  height = 320,
}: {
  data: { label: string; actual: number | null; fitted: number | null; forecast: number | null; band: [number, number] | null }[];
  format?: ValueFormat;
  height?: number;
}) {
  if (!data.length) return <Empty height={height} message="No data." />;
  return (
    <div role="img" aria-label="Forecast chart: actual values, fitted trend and projected values with a 95% interval">
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} minTickGap={16} />
          <YAxis tick={axisStyle} tickLine={false} axisLine={false} tickFormatter={fmt(format, true)} width={64} />
          <Tooltip
            formatter={(value, name) => [Array.isArray(value) ? `${fmt(format)(value[0])} – ${fmt(format)(value[1])}` : fmt(format)(value), name]}
            contentStyle={{ borderRadius: 8, borderColor: "#e2e8f0", fontSize: 12 }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
          <Area dataKey="band" name="95% projection interval" stroke="none" fill={COLORS.amber} fillOpacity={0.15} isAnimationActive={false} />
          <Line dataKey="actual" name="Actual (recorded)" stroke={COLORS.navy} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          <Line dataKey="fitted" name="Model fit" stroke={COLORS.slate} strokeWidth={1.5} dot={false} strokeDasharray="2 3" isAnimationActive={false} />
          <Line dataKey="forecast" name="PROJECTED (forecast)" stroke={COLORS.amber} strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 3 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function IndexComparisonChart({
  data,
  height = 260,
}: {
  data: { label: string; current: number | null; previous: number | null }[];
  height?: number;
}) {
  if (!data.some((d) => d.current !== null || d.previous !== null)) return <Empty height={height} message="Not enough data to compare impact dimensions." />;
  return (
    <div role="img" aria-label="Tourism impact index comparison, current vs previous period">
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} />
          <YAxis domain={[0, 100]} tick={axisStyle} tickLine={false} axisLine={false} width={40} />
          <Tooltip formatter={(v, n) => [v === null || v === undefined ? "n/a" : Number(v).toFixed(1) + " / 100", n]} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
          <Bar dataKey="previous" name="Previous period" fill={COLORS.slate} radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
          <Bar dataKey="current" name="Selected period" fill={COLORS.teal} radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HorizontalBarChart({
  data,
  bars,
  format = "number",
  height,
}: {
  data: Record<string, string | number | null>[];
  bars: SeriesDef[];
  format?: ValueFormat;
  height?: number;
}) {
  const h = height ?? Math.max(160, data.length * 44 + 40);
  if (!data.length) return <Empty height={h} message="No data recorded for this period." />;
  return (
    <div role="img" aria-label={`Bar chart of ${bars.map((b) => b.label).join(", ")}`}>
      <ResponsiveContainer width="100%" height={h}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" tick={axisStyle} tickLine={false} axisLine={false} tickFormatter={fmt(format, true)} />
          <YAxis type="category" dataKey="label" tick={axisStyle} tickLine={false} axisLine={false} width={150} />
          <Tooltip formatter={(v, n) => [fmt(format)(v), n]} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
          {bars.map((b) => (
            <Bar key={b.key} dataKey={b.key} name={b.label} fill={b.color} stackId={b.stack} maxBarSize={22} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
