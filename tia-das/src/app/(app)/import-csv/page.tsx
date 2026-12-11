import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/lookups";
import { CSV_IMPORT_TYPES, CSV_MAX_ROWS, CSV_SOURCE_COOKIE } from "@/lib/csv-import";
import { Alert, Badge, Card, EmptyState, PageHeader, btn, input } from "@/components/ui";
import { deleteImport, undoImport, restoreImport } from "./undo-actions";
import { ImportJourney } from "@/components/import/ImportJourney";
import { getRecentImports } from "@/lib/import-history";
import { dateTime } from "@/lib/format";
import { ImportCsvForm } from "./ImportCsvForm";

export const metadata: Metadata = { title: "Import CSV" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ImportCsvPage({ searchParams }: Props) {
  const me = await requireAdmin(["encoder", "admin"]);
  const isAdmin = me.role === "admin";
  const sp = await searchParams;
  const supabase = await createClient();
  const lastSource = (await cookies()).get(CSV_SOURCE_COOKIE)?.value;
  const [{ data: sources }, { data: destinations }, recent] = await Promise.all([
    supabase.from("data_sources").select("id, name, code, source_type, is_active").order("source_type", { ascending: false }).order("name"),
    supabase.from("destinations").select("name, slug").is("archived_at", null).order("name"),
    getRecentImports(supabase),
  ]);

  return (
    <>
      <PageHeader
        title="Import CSV from a Subsystem"
        description={
          <>
            Bring in aggregated data exported by CONNECT-DAET subsystems (or another source) as a CSV file. Each row is checked with the same
            rules as the <Link className="text-navy-700 underline" href="/data-sources">ingestion API</Link> and recorded in{" "}
            <Link className="text-navy-700 underline" href="/import-logs">Import Logs</Link>.
          </>
        }
      />

      <ImportCsvForm
        sources={(sources ?? []).map((s) => ({ id: s.id, name: s.name, code: s.code, isSubsystem: s.source_type === "subsystem", active: s.is_active }))}
        types={CSV_IMPORT_TYPES}
        initialType={one(sp.type)}
        initialSource={lastSource}
      />

      <div id="recent-imports" className="mt-4 space-y-2">
        {one(sp.undone) && (
          <Alert tone="success" title="Import undone">
            {one(sp.undone)} record(s) from {one(sp.file)} were removed from the system. They are kept in the archive and can be restored.
          </Alert>
        )}
        {one(sp.restored) && (
          <Alert tone="success" title="Import restored">{one(sp.restored)} record(s) from {one(sp.file)} are back in the system.</Alert>
        )}
        {one(sp.deleted) && (
          <Alert tone="success" title="Import deleted permanently">
            {one(sp.deleted)} record(s) and the import history of {one(sp.file)} were deleted. The deletion is recorded in the Audit Logs.
          </Alert>
        )}
        {one(sp.undoError) && <Alert tone="error">{one(sp.undoError)}</Alert>}
      </div>

      <Card className="mt-4" title="Recent imports" subtitle="What each uploaded file added and the path it went through"
        actions={<Link className="text-sm text-navy-700 underline" href="/import-logs">All Import Logs</Link>}>
        {recent.length === 0 ? (
          <EmptyState title="No CSV files imported yet">After a file is imported, its journey and what it added appear here.</EmptyState>
        ) : (
          <div className="space-y-3">
            {recent.map((imp, i) => (
              <details key={imp.key} open={i === 0} className="group rounded-xl border border-slate-200 p-3 open:bg-white">
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold text-navy-900">{imp.fileName}</span>
                  <span className="text-slate-500">{imp.sourceName}</span>
                  <Badge tone="navy">{imp.typeLabel}</Badge>
                  {imp.undone > 0 && imp.active === 0
                    ? <Badge tone="red">Undone</Badge>
                    : <Badge tone="green">{imp.counts.imported} added</Badge>}
                  {imp.undone > 0 && imp.active > 0 && <Badge tone="amber">{imp.undone} undone</Badge>}
                  {imp.counts.duplicate + imp.counts.error > 0 && <Badge tone="amber">{imp.counts.duplicate + imp.counts.error} skipped</Badge>}
                  <span className="ml-auto text-xs text-slate-500">{dateTime(imp.at)} · by {imp.uploadedBy}</span>
                </summary>
                {imp.undone > 0 && (
                  <div className="mt-3">
                    <Alert tone="warning" title={`${imp.undone} record(s) from this import were removed (Undo import)`}>
                      {dateTime(imp.undoneAt)} · by {imp.undoneNote}
                    </Alert>
                  </div>
                )}
                {isAdmin && (
                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    {imp.active > 0 && (
                      <details className="rounded-lg border border-red-200 bg-red-50/50 p-2 text-sm">
                        <summary className="cursor-pointer font-medium text-red-700">Undo this import</summary>
                        <form action={undoImport} className="mt-2 space-y-2">
                          <input type="hidden" name="sourceId" value={imp.sourceId} />
                          <input type="hidden" name="at" value={imp.at} />
                          <input type="hidden" name="file" value={imp.fileName} />
                          <p className="max-w-md text-slate-700">
                            Removes the {imp.active} {imp.typeLabel.toLowerCase()} record(s) this file added from {imp.moduleKey ? "its module, " : ""}
                            the Dashboard, Reports and AI Analytics. They are archived, not deleted, and can be restored.
                          </p>
                          <label className="block">
                            <span className="text-xs font-medium text-slate-600">Reason (kept in the audit trail)</span>
                            <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. wrong file, test data" className={input} />
                          </label>
                          <button type="submit" className={btn.danger}>Undo import</button>
                        </form>
                      </details>
                    )}
                    {imp.undone > 0 && (
                      <form action={restoreImport}>
                        <input type="hidden" name="sourceId" value={imp.sourceId} />
                        <input type="hidden" name="at" value={imp.at} />
                        <input type="hidden" name="file" value={imp.fileName} />
                        <button type="submit" className={btn.secondary}>Restore import</button>
                      </form>
                    )}
                    <details className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm">
                      <summary className="cursor-pointer font-medium text-red-800">Delete permanently</summary>
                      <form action={deleteImport} className="mt-2 space-y-2">
                        <input type="hidden" name="sourceId" value={imp.sourceId} />
                        <input type="hidden" name="at" value={imp.at} />
                        <input type="hidden" name="file" value={imp.fileName} />
                        <p className="max-w-md text-red-900">
                          <strong>This cannot be undone.</strong> Deletes the {imp.active + imp.undone} record(s) from {imp.fileName} and
                          this upload&apos;s Import Logs rows. Only an entry in the Audit Logs remains. To be able to bring the data back, use Undo import instead.
                        </p>
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600">Reason (kept in the Audit Logs)</span>
                          <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. test data, wrong subsystem" className={input} />
                        </label>
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600">Type DELETE to confirm</span>
                          <input name="confirm" required pattern="[Dd][Ee][Ll][Ee][Tt][Ee]" autoComplete="off" className={input} />
                        </label>
                        <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800">
                          Delete permanently
                        </button>
                      </form>
                    </details>
                  </div>
                )}
                <div className="mt-3">
                  <ImportJourney
                    fileName={imp.fileName}
                    sourceName={imp.sourceName}
                    typeLabel={imp.typeLabel}
                    moduleKey={imp.moduleKey}
                    table={imp.table}
                    origin={imp.origin}
                    rowsChecked={imp.rowsChecked}
                    counts={imp.counts}
                    committed
                    summary={imp.summary}
                  />
                </div>
              </details>
            ))}
          </div>
        )}
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="How CSV import works">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
            <li>Choose the subsystem the file came from (TIA-DAS remembers it for next time).</li>
            <li>Drop the CSV file in. TIA-DAS reads the column names, works out the type of data and checks every row. Nothing is saved yet.</li>
            <li>Each row is shown as Ready, Duplicate or Error with the reason. Click <strong>Import</strong> to save the ready rows.</li>
            <li>Column names do not have to match exactly: <code>Date</code>, <code>Local visitors</code> or <code>Revenue</code> are understood. Other columns are skipped.</li>
            <li>Uploading the same rows again is detected and skipped. Each imported record notes the subsystem, the file, the row and who uploaded it.</li>
            <li>A file made with TIA-DAS&apos;s own <strong>Export CSV</strong> also works: its note line, system columns and TOTAL row are skipped.</li>
          </ol>
          <p className="mt-3 text-xs text-slate-500">
            Up to {CSV_MAX_ROWS.toLocaleString()} rows per file. Aggregated figures only — rows with names, email addresses or phone numbers are rejected.
          </p>
        </Card>
        <Card title="Destinations" subtitle="Use the code or the name in the destination column">
          {destinations?.length ? (
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {destinations.map((d) => (
                <li key={d.slug} className="flex justify-between gap-2 rounded bg-slate-50 px-2 py-1">
                  <span className="truncate text-slate-700">{d.name}</span>
                  <code className="text-xs text-navy-800">{d.slug}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No destinations yet.</p>
          )}
        </Card>
      </div>
    </>
  );
}
