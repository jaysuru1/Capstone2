"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { Download, FileUp, Loader2, RotateCcw, SearchCheck, Upload } from "lucide-react";
import { CSV_MAX_CHARS, csvTemplate, type CsvImportType } from "@/lib/csv-import";
import { Alert, Badge, Card, Table, btn, input, label, td, th, type Tone } from "@/components/ui";
import { commitCsvImport, previewCsvImport, type CsvImportResult } from "./actions";

type Source = { id: string; name: string; isSubsystem: boolean };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "teal" },
  imported: { label: "Imported", tone: "green" },
  duplicate: { label: "Duplicate", tone: "blue" },
  error: { label: "Error", tone: "red" },
};

export function ImportCsvForm({ sources, types, initialType }: { sources: Source[]; types: CsvImportType[]; initialType?: string }) {
  const [sourceId, setSourceId] = useState(sources.find((s) => s.isSubsystem)?.id ?? sources[0]?.id ?? "");
  const [typeKey, setTypeKey] = useState(types.some((t) => t.key === initialType) ? initialType! : types[0].key);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"check" | "import" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const type = types.find((t) => t.key === typeKey)!;
  const shownColumns = type.columns.filter((c) => c.name !== "event_id").slice(0, 6);
  const committed = Boolean(result?.committed);

  const reset = (keepFile = false) => {
    setResult(null);
    setFilter("all");
    if (!keepFile) {
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([csvTemplate(type)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tiadas-${type.key}-template.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const onFile = async (f: File | undefined) => {
    reset(true);
    if (!f) return setFile(null);
    if (!/\.csv$/i.test(f.name)) {
      setResult({ error: "Choose a .csv file. In Excel use File › Save As › CSV (Comma delimited)." });
      return setFile(null);
    }
    if (f.size > CSV_MAX_CHARS) {
      setResult({ error: "The file is too large. Split it into files of up to 1,000 rows." });
      return setFile(null);
    }
    setFile({ name: f.name, text: await f.text() });
  };

  const send = (commit: boolean) => {
    if (!file) return;
    setBusy(commit ? "import" : "check");
    startTransition(async () => {
      try {
        const input = { sourceId, type: typeKey, fileName: file.name, csv: file.text };
        setResult(await (commit ? commitCsvImport(input) : previewCsvImport(input)));
        setFilter("all");
      } catch {
        setResult({ error: "The server could not process the file. Please try again." });
      } finally {
        setBusy(null);
      }
    });
  };

  const rows = useMemo(
    () => (result?.rows ?? []).filter((r) => filter === "all" || r.status === filter),
    [result, filter],
  );
  const counts = result?.counts;

  return (
    <div className="space-y-4">
      <Card title="1. Choose the source and type of data">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className={label} htmlFor="csv-source">Data source (where the file came from)</label>
            <select id="csv-source" className={input} value={sourceId} disabled={pending || committed} onChange={(e) => { setSourceId(e.target.value); reset(true); }}>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="csv-type">Type of data in the file</label>
            <select id="csv-type" className={input} value={typeKey} disabled={pending || committed} onChange={(e) => { setTypeKey(e.target.value); reset(true); }}>
              {types.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">{type.description}</p>
          </div>
        </div>

        <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <summary className="cursor-pointer font-medium text-navy-800">Columns for {type.label} ({type.columns.length})</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {type.columns.map((c) => (
              <li key={c.name} className="text-xs text-slate-700">
                <code className="font-semibold text-navy-800">{c.name}</code>
                {c.required && <span className="text-red-600"> *</span>} — {c.help}
              </li>
            ))}
          </ul>
          {type.rule && <p className="mt-2 text-xs text-slate-600"><strong>Rule:</strong> {type.rule}</p>}
          <p className="mt-1 text-xs text-slate-500"><span className="text-red-600">*</span> required. Column order does not matter; blank cells are treated as empty.</p>
        </details>
        <button type="button" className={btn.secondary + " mt-3"} onClick={downloadTemplate}>
          <Download className="h-4 w-4" /> Download {type.label} template
        </button>
      </Card>

      <Card title="2. Upload and check the file">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className={label} htmlFor="csv-file">CSV file</label>
            <input
              id="csv-file"
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              disabled={pending || committed}
              onChange={(e) => onFile(e.target.files?.[0])}
              className={input + " file:mr-3 file:rounded-md file:border-0 file:bg-navy-800 file:px-3 file:py-1 file:text-sm file:text-white"}
            />
          </div>
          <button type="button" className={btn.primary} disabled={!file || !sourceId || pending || committed} onClick={() => send(false)}>
            {busy === "check" ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCheck className="h-4 w-4" />} Check file
          </button>
        </div>

        {result?.error && <div className="mt-4"><Alert tone="error">{result.error}</Alert></div>}

        {counts && (
          <div className="mt-4 space-y-3">
            {committed ? (
              <Alert tone={counts.imported ? "success" : "warning"} title={`${counts.imported} row${counts.imported === 1 ? "" : "s"} imported from ${file?.name}`}>
                Imported rows are <strong>pending</strong> until the Tourism Administrator verifies them.{" "}
                {counts.duplicate + counts.error > 0 && `${counts.duplicate + counts.error} row(s) were skipped. `}
                <Link className="underline" href={`/data/${result?.moduleKey}?status=pending`}>View pending records</Link> ·{" "}
                <Link className="underline" href="/import-logs">Import Logs</Link>
              </Alert>
            ) : (
              <Alert tone={counts.ready ? "info" : "warning"} title={counts.ready ? `${counts.ready} row(s) ready to import` : "No rows can be imported"}>
                Nothing has been saved yet. {counts.error > 0 && "Rows with errors will be skipped — fix them in the file and check again, or import the ready rows now."}
              </Alert>
            )}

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
                  <button type="button" className={btn.teal} disabled={!counts.ready || pending} onClick={() => send(true)}>
                    {busy === "import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Import {counts.ready} ready row{counts.ready === 1 ? "" : "s"}
                  </button>
                )}
                <button type="button" className={btn.secondary} disabled={pending} onClick={() => reset()}>
                  {committed ? <FileUp className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} {committed ? "Import another file" : "Start over"}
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
    </div>
  );
}
