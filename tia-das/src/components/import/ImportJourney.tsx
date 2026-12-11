import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight, Database, FileUp, LayoutDashboard, ListChecks, ShieldCheck, Sigma, TableProperties,
} from "lucide-react";
import type { CsvOrigin, ImportFigure } from "@/lib/csv-import";
import { MODULES, type ModuleKey } from "@/lib/modules/definitions";
import { formatDate } from "@/lib/period";
import { num, peso } from "@/lib/format";

type Tone = "done" | "warn" | "wait";

const TONE: Record<Tone, { ring: string; icon: string; value: string }> = {
  done: { ring: "border-teal-200 bg-teal-50/60", icon: "bg-teal-600 text-white", value: "text-teal-900" },
  warn: { ring: "border-amber-200 bg-amber-50/70", icon: "bg-amber-500 text-white", value: "text-amber-900" },
  wait: { ring: "border-dashed border-slate-300 bg-white", icon: "bg-slate-200 text-slate-500", value: "text-slate-400" },
};

function Step({ n, icon, title, value, unit, children, tone }: {
  n: number; icon: ReactNode; title: string; value: ReactNode; unit: string; children?: ReactNode; tone: Tone;
}) {
  const t = TONE[tone];
  return (
    <li className={`relative flex min-w-0 flex-col rounded-xl border p-3 ${t.ring}`}>
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${t.icon}`}>{icon}</span>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Step {n}</span>
      </div>
      <p className="mt-2 text-sm font-semibold text-navy-900">{title}</p>
      <p className={`mt-1 text-2xl font-bold leading-none ${t.value}`}>{value}</p>
      <p className="text-xs text-slate-500">{unit}</p>
      {children && <div className="mt-2 text-xs leading-relaxed text-slate-600">{children}</div>}
    </li>
  );
}

function Arrow() {
  return (
    <li aria-hidden className="hidden items-center justify-center text-slate-300 xl:flex">
      <ArrowRight className="h-5 w-5" />
    </li>
  );
}

const fmt = (f: ImportFigure) => (f.format === "peso" ? peso(f.value) : f.format === "rating" ? `${num(f.value, 2)} / 5` : num(f.value));

export type ImportJourneyProps = {
  fileName: string;
  sourceName: string;
  typeLabel: string;
  moduleKey?: string;
  /** Database table the records go to */
  table?: string;
  origin?: CsvOrigin | null;
  /** Rows checked after any summarizing */
  rowsChecked: number;
  counts: { ready: number; imported: number; duplicate: number; error: number };
  committed: boolean;
  summary: { figures: ImportFigure[]; from: string | null; to: string | null; destinations: number; municipalityWide: boolean };
};

/**
 * The path an uploaded CSV file takes through TIA-DAS, step by step, with the
 * numbers of each step and what the import added. Used right after an upload
 * and in the recent-imports history.
 */
export function ImportJourney(p: ImportJourneyProps) {
  const booking = p.origin?.kind === "booking_export";
  const fileRows = p.origin?.fileRows ?? p.rowsChecked;
  const valid = p.counts.ready + p.counts.imported;
  const skipped = p.counts.duplicate + p.counts.error;
  const mod = p.moduleKey && p.moduleKey in MODULES ? MODULES[p.moduleKey as ModuleKey] : null;
  const ignored = p.origin?.ignoredColumns ?? [];
  const s = p.summary;

  return (
    <div className="space-y-4">
      <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr_auto_1fr_auto_1fr]">
        <Step n={1} icon={<FileUp className="h-4 w-4" />} title="File received" value={num(fileRows)} unit="rows in the file" tone="done">
          <span className="break-all font-medium text-slate-700">{p.fileName}</span> from {p.sourceName}
        </Step>
        <Arrow />
        <Step n={2} icon={<ShieldCheck className="h-4 w-4" />} title="Personal data removed"
          value={num(booking ? p.origin!.personalRowsRemoved : ignored.length)}
          unit={booking ? "account & booking rows de-identified" : "columns not used"} tone="done">
          {booking
            ? "Names and email addresses are never stored. Only counts and totals go on."
            : ignored.length
              ? <>Skipped: {ignored.join(", ")}. Names, emails and phone numbers are rejected.</>
              : "No extra columns. Names, emails and phone numbers are rejected."}
        </Step>
        <Arrow />
        <Step n={3} icon={booking ? <Sigma className="h-4 w-4" /> : <TableProperties className="h-4 w-4" />}
          title={booking ? "Summarized" : "Read as " + p.typeLabel} value={num(p.rowsChecked)}
          unit={booking ? "monthly economic rows" : "rows read"} tone="done">
          {booking
            ? <>{num(p.origin!.summarizedFrom)} records → payments become revenue, bookings become visitor spending, guides and operators become jobs and establishments.</>
            : "Column names are matched to TIA-DAS fields."}
        </Step>
        <Arrow />
        <Step n={4} icon={<ListChecks className="h-4 w-4" />} title="Checked" value={num(valid)} unit="valid rows" tone={skipped ? "warn" : "done"}>
          {skipped ? <>{num(p.counts.duplicate)} duplicate · {num(p.counts.error)} with errors (skipped)</> : "Dates, amounts, destinations and duplicates checked."}
        </Step>
        <Arrow />
        <Step n={5} icon={<Database className="h-4 w-4" />} title={p.committed ? "Saved" : "Not saved yet"}
          value={p.committed ? num(p.counts.imported) : "—"} unit={p.committed ? "records stored" : "click Import to save"}
          tone={p.committed ? (p.counts.imported ? "done" : "warn") : "wait"}>
          {p.table && <>Table <code className="text-[11px]">{p.table}</code>, with source, file, row and uploader noted. Every row is logged.</>}
        </Step>
        <Arrow />
        <Step n={6} icon={<LayoutDashboard className="h-4 w-4" />} title="Shown in the system" value={p.committed && p.counts.imported ? "Live" : "—"}
          unit={p.committed && p.counts.imported ? "in these pages" : "after import"} tone={p.committed && p.counts.imported ? "done" : "wait"}>
          <span className="flex flex-wrap gap-x-2 gap-y-0.5">
            {mod && <Link className="underline" href={`/data/${mod.key}`}>{mod.title}</Link>}
            <Link className="underline" href="/dashboard">Dashboard</Link>
            <Link className="underline" href="/reports">Reports</Link>
            <Link className="underline" href="/ai-analytics">AI Analytics</Link>
            <Link className="underline" href="/import-logs">Import Logs</Link>
          </span>
        </Step>
      </ol>

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {p.committed ? "What was added" : "What will be added"} · {p.typeLabel}
        </p>
        <dl className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">Records</dt>
            <dd className="text-lg font-semibold text-navy-900">{num(p.committed ? p.counts.imported : p.counts.ready)}</dd>
          </div>
          {s.figures.map((f) => (
            <div key={f.label}>
              <dt className="text-xs text-slate-500">{f.label}</dt>
              <dd className="text-lg font-semibold text-navy-900">{fmt(f)}</dd>
            </div>
          ))}
          {s.from && (
            <div>
              <dt className="text-xs text-slate-500">Period covered</dt>
              <dd className="text-sm font-semibold text-navy-900">{formatDate(s.from)}{s.to && s.to !== s.from ? ` – ${formatDate(s.to)}` : ""}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-slate-500">Destinations</dt>
            <dd className="text-sm font-semibold text-navy-900">
              {s.destinations ? `${num(s.destinations)} destination${s.destinations === 1 ? "" : "s"}` : ""}
              {s.destinations && s.municipalityWide ? " + " : ""}
              {s.municipalityWide ? "municipality-wide" : ""}
              {!s.destinations && !s.municipalityWide ? "—" : ""}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
