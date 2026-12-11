"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { Download, FileSpreadsheet, FileUp, Loader2, SearchCheck, Upload, X } from "lucide-react";
import { parseCsv } from "@/lib/csv";
import { CSV_MAX_CHARS, CSV_SOURCE_COOKIE, csvTemplate, detectCsvType, findHeaderRow, summarizeImport, type CsvImportType } from "@/lib/csv-import";
import { ImportJourney } from "@/components/import/ImportJourney";
import { Alert, Badge, Card, Table, btn, input, label, td, th, type Tone } from "@/components/ui";
import { commitCsvImport, previewCsvImport, type CsvImportResult } from "./actions";

type Source = { id: string; name: string; code: string; isSubsystem: boolean; active: boolean };

const AUTO = "auto";

const STATUS: Record<string, { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "teal" },
  imported: { label: "Imported", tone: "green" },
  duplicate: { label: "Duplicate", tone: "blue" },
  error: { label: "Error", tone: "red" },
};

/** Header row of a CSV file (after any "# note" lines). */
function headerOf(text: string): string[] {
  // Only the first few lines are needed to find the header
  const table = parseCsv(text.slice(0, 20_000));
  return table[findHeaderRow(table)] ?? [];
}

export function ImportCsvForm({
  sources,
  types,
  initialType,
  initialSource,
}: {
  sources: Source[];
  types: CsvImportType[];
  initialType?: string;
  initialSource?: string;
}) {
  const [sourceId, setSourceId] = useState(
    sources.find((s) => s.id === initialSource)?.id ?? sources.find((s) => s.isSubsystem && s.active)?.id ?? sources[0]?.id ?? "",
  );
  const [typeChoice, setTypeChoice] = useState(types.some((t) => t.key === initialType) ? initialType! : AUTO);
  const [file, setFile] = useState<{ name: string; text: string; detected: CsvImportType | null } | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [dragging, setDragging] = useState(false);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"check" | "import" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const type: CsvImportType | null =
    typeChoice === AUTO ? file?.detected ?? null : types.find((t) => t.key === typeChoice) ?? null;
  const shownColumns = (type?.columns ?? []).filter((c) => c.name !== "event_id").slice(0, 6);
  const committed = Boolean(result?.committed);
  const locked = pending || committed;

  const reset = (keepFile = false) => {
    setResult(null);
    setFilter("all");
    if (!keepFile) {
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const downloadTemplate = (t: CsvImportType) => {
    const blob = new Blob([csvTemplate(t)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tiadas-${t.key}-template.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const check = (f: { name: string; text: string }, t: CsvImportType | null, commit = false) => {
    if (!t || !sourceId) return;
    setBusy(commit ? "import" : "check");
    startTransition(async () => {
      try {
        const payload = { sourceId, type: t.key, fileName: f.name, csv: f.text };
        setResult(await (commit ? commitCsvImport(payload) : previewCsvImport(payload)));
        setFilter("all");
      } catch {
        setResult({ error: "The server could not process the file. Please try again." });
      } finally {
        setBusy(null);
      }
    });
  };

  const onFile = async (f: File | undefined) => {
    reset(true);
    if (!f) return setFile(null);
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") {
      setFile(null);
      return setResult({ error: "Choose a .csv file. In Excel or Google Sheets use File › Save As / Download › CSV (Comma delimited)." });
    }
    if (f.size > CSV_MAX_CHARS) {
      setFile(null);
      return setResult({ error: "The file is too large. Split it into files of up to 1,000 rows." });
    }
    const text = await f.text();
    const detected = detectCsvType(headerOf(text), types);
    const loaded = { name: f.name, text, detected };
    setFile(loaded);
    // Check right away: nothing is saved until Import is clicked
    const t = typeChoice === AUTO ? detected : types.find((x) => x.key === typeChoice) ?? null;
    check(loaded, t);
  };

  const rows = useMemo(
    () => (result?.rows ?? []).filter((r) => filter === "all" || r.status === filter),
    [result, filter],
  );
  const counts = result?.counts;
  const needsType = Boolean(file && !type);

  return (
    <div className="space-y-4">
      <Card title="Upload a CSV file from a subsystem">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className={label} htmlFor="csv-source">Data source (where the file came from)</label>
            <select
              id="csv-source"
              className={input}
              value={sourceId}
              disabled={locked}
              onChange={(e) => {
                setSourceId(e.target.value);
                document.cookie = `${CSV_SOURCE_COOKIE}=${e.target.value}; path=/import-csv; max-age=31536000; samesite=lax`;
                reset(true);
              }}
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (switched off)"}</option>
              ))}
            </select>
            {sources.find((s) => s.id === sourceId)?.active === false && (
              <p className="mt-1 text-xs text-slate-500">
                This source is switched off in <Link className="underline" href="/data-sources">Data Sources</Link>, so its API key does not work. Files can still be imported here.
              </p>
            )}
          </div>
          <div>
            <label className={label} htmlFor="csv-type">Type of data in the file</label>
            <select
              id="csv-type"
              className={input}
              value={typeChoice}
              disabled={locked}
              onChange={(e) => {
                setTypeChoice(e.target.value);
                reset(true);
                const t = e.target.value === AUTO ? file?.detected ?? null : types.find((x) => x.key === e.target.value) ?? null;
                if (file) check(file, t);
              }}
            >
              <option value={AUTO}>
                Detect from the file{typeChoice === AUTO && file?.detected ? ` (${file.detected.label})` : ""}
              </option>
              {types.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              {type ? type.description : "TIA-DAS reads the column names and picks the type for you."}
            </p>
          </div>
        </div>

        {/* Drop zone */}
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose or drop a CSV file"
          onClick={() => !locked && fileInput.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !locked && fileInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!locked) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!locked) onFile(e.dataTransfer.files?.[0]);
          }}
          className={`mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
            locked ? "cursor-default opacity-70" : "cursor-pointer hover:border-navy-400 hover:bg-slate-50"
          } ${dragging ? "border-teal-500 bg-teal-50" : "border-slate-300"}`}
        >
          {file ? (
            <>
              <FileSpreadsheet className="h-8 w-8 text-navy-700" />
              <p className="text-sm font-medium text-navy-900">{file.name}</p>
              <p className="text-xs text-slate-500">
                {type ? <>Read as <strong>{type.label}</strong></> : "Type of data not recognized"} · click or drop another file to replace it
              </p>
            </>
          ) : (
            <>
              <FileUp className="h-8 w-8 text-slate-400" />
              <p className="text-sm font-medium text-slate-700">Drop the CSV file here, or click to choose it</p>
              <p className="text-xs text-slate-500">The file is checked automatically. Nothing is saved until you click Import.</p>
            </>
          )}
          <input
            ref={fileInput}
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            disabled={locked}
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </div>

        {busy === "check" && (
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Checking the file…</p>
        )}

        {needsType && !busy && (
          <div className="mt-4">
            <Alert tone="warning" title="Which type of data is in this file?">
              The column names did not match one type of data. Choose it in <strong>Type of data in the file</strong> above, or
              rename the columns as in a template below.
            </Alert>
          </div>
        )}

        {result?.error && <div className="mt-4"><Alert tone="error">{result.error}</Alert></div>}

        {file && type && !counts && !busy && result?.error && (
          <button type="button" className={btn.secondary + " mt-3"} onClick={() => check(file, type)}>
            <SearchCheck className="h-4 w-4" /> Check again
          </button>
        )}

        {counts && (
          <div className="mt-4 space-y-3">
            {type && file && (
              <ImportJourney
                fileName={file.name}
                sourceName={result?.sourceName ?? ""}
                typeLabel={type.label}
                moduleKey={result?.moduleKey}
                table={result?.table}
                origin={result?.origin}
                rowsChecked={result?.rows?.length ?? 0}
                counts={counts}
                committed={committed}
                summary={summarizeImport(
                  type.key,
                  (result?.rows ?? []).filter((r) => r.status === (committed ? "imported" : "ready")).map((r) => r.cells),
                )}
              />
            )}
            {committed ? (
              <Alert tone={counts.imported ? "success" : "warning"} title={`${counts.imported} row${counts.imported === 1 ? "" : "s"} imported from ${file?.name}`}>
                {counts.duplicate + counts.error > 0 && `${counts.duplicate + counts.error} row(s) were skipped. `}
                <Link className="underline" href={`/data/${result?.moduleKey}`}>View the records</Link> ·{" "}
                <Link className="underline" href="/import-logs">Import Logs</Link>
              </Alert>
            ) : (
              <Alert tone={counts.ready ? "info" : "warning"} title={counts.ready ? `${counts.ready} row(s) ready to import` : "No rows can be imported"}>
                Nothing has been saved yet. {counts.error > 0 && "Rows with errors will be skipped — fix them in the file and drop it again, or import the ready rows now."}
              </Alert>
            )}
            {result?.notice && <Alert tone="info">{result.notice}</Alert>}

            <div className="flex flex-wrap items-center gap-2">
              {(["all", "ready", "imported", "duplicate", "error"] as const).map((s) => {
                const n = s === "all" ? result?.rows?.length ?? 0 : counts[s];
                if (s !== "all" && !n) return null;
                return (
                  <button key={s} type="button" onClick={() => setFilter(s)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${filter === s ? "bg-navy-800 text-white ring-navy-800" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>
                    {s === "all" ? "All" : STATUS[s].label} ({n})
                  </button>
                );
              })}
              <div className="ml-auto flex gap-2">
                {!committed && (
                  <button type="button" className={btn.teal} disabled={!counts.ready || pending} onClick={() => file && check(file, type, true)}>
                    {busy === "import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Import {counts.ready} ready row{counts.ready === 1 ? "" : "s"}
                  </button>
                )}
                <button type="button" className={btn.secondary} disabled={pending} onClick={() => reset()}>
                  {committed ? <FileUp className="h-4 w-4" /> : <X className="h-4 w-4" />} {committed ? "Import another file" : "Cancel"}
                </button>
              </div>
            </div>

            <Table>
              <thead>
                <tr>
                  <th className={th}>Row</th>
                  <th className={th}>Status</th>
                  {shownColumns.map((c) => <th key={c.name} className={th}>{c.name}</th>)}
                  <th className={th}>Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, 300).map((r) => (
                  <tr key={r.row} className={r.status === "error" ? "bg-red-50/50" : undefined}>
                    <td className={td + " text-xs text-slate-500"}>{r.row}</td>
                    <td className={td}><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
                    {shownColumns.map((c) => (
                      <td key={c.name} className={td + " max-w-[180px] truncate text-xs"} title={r.cells[c.name]}>{r.cells[c.name] || <span className="text-slate-300">—</span>}</td>
                    ))}
                    <td className={td + " max-w-sm text-xs text-slate-600"}>{r.message ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {rows.length > 300 && <p className="text-xs text-slate-500">Showing the first 300 of {rows.length} rows. Use the filters above to see the rest.</p>}
          </div>
        )}
      </Card>

      <Card title="Templates and columns" subtitle="Subsystems can use these column names; common alternatives are recognized too">
        <div className="flex flex-wrap gap-2">
          {types.map((t) => (
            <button key={t.key} type="button" className={btn.small} onClick={() => downloadTemplate(t)}>
              <Download className="h-3.5 w-3.5" /> {t.label}
            </button>
          ))}
        </div>
        <div className="mt-3 space-y-2">
          {types.map((t) => (
            <details key={t.key} open={type?.key === t.key} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <summary className="cursor-pointer font-medium text-navy-800">{t.label} ({t.columns.length} columns)</summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {t.columns.map((c) => (
                  <li key={c.name} className="text-xs text-slate-700">
                    <code className="font-semibold text-navy-800">{c.name}</code>
                    {c.required && <span className="text-red-600"> *</span>} — {c.help}
                    {c.aliases?.length ? <span className="text-slate-500"> Also read: {c.aliases.slice(0, 4).join(", ")}.</span> : null}
                  </li>
                ))}
              </ul>
              {t.rule && <p className="mt-2 text-xs text-slate-600"><strong>Rule:</strong> {t.rule}</p>}
            </details>
          ))}
          <p className="text-xs text-slate-500">
            <span className="text-red-600">*</span> required. Column order and letter case do not matter; other columns in the file are skipped.
          </p>
        </div>
      </Card>
    </div>
  );
}
