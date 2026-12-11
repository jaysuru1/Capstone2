import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/lookups";
import { CSV_IMPORT_TYPES, CSV_MAX_ROWS } from "@/lib/csv-import";
import { Card, PageHeader } from "@/components/ui";
import { ImportCsvForm } from "./ImportCsvForm";

export const metadata: Metadata = { title: "Import CSV" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ImportCsvPage({ searchParams }: Props) {
  await requireAdmin(["encoder", "admin"]);
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: sources }, { data: destinations }] = await Promise.all([
    supabase.from("data_sources").select("id, name, code, source_type").eq("is_active", true).order("source_type", { ascending: false }).order("name"),
    supabase.from("destinations").select("name, slug").is("archived_at", null).order("name"),
  ]);

  return (
    <>
      <PageHeader
        title="Import CSV from a Subsystem"
        description={
          <>
            Bring in aggregated data exported by CONNECT-DAET subsystems (or another source) as a CSV file. Each row is checked with the same
            rules as the <Link className="text-navy-700 underline" href="/data-sources">ingestion API</Link>, saved as <strong>pending</strong> for the
            Tourism Administrator to verify, and recorded in <Link className="text-navy-700 underline" href="/import-logs">Import Logs</Link>.
          </>
        }
      />

      <ImportCsvForm
        sources={(sources ?? []).map((s) => ({ id: s.id, name: s.name, isSubsystem: s.source_type === "subsystem" }))}
        types={CSV_IMPORT_TYPES}
        initialType={one(sp.type)}
      />

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="How CSV import works">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
            <li>Choose the subsystem the file came from and the type of data in it. One file holds one type of data.</li>
            <li>Download the template, or make sure the subsystem&apos;s export uses the same column names. Save it as <strong>CSV (Comma delimited)</strong> from Excel or Google Sheets.</li>
            <li>Upload the file and click <strong>Check file</strong>. Nothing is saved yet: every row is shown as Ready, Duplicate or Error with the reason.</li>
            <li>Fix rows with errors in the file and check again, or click <strong>Import</strong> to save only the ready rows.</li>
            <li>Imported rows are <strong>pending</strong> until the Tourism Administrator verifies them. Uploading the same rows again is detected and skipped.</li>
            <li>Each imported record notes the subsystem, the file, the row and who uploaded it. Good practice: a different person verifies the data than the one who imported it.</li>
          </ol>
          <p className="mt-3 text-xs text-slate-500">
            Up to {CSV_MAX_ROWS.toLocaleString()} rows per file. Aggregated figures only — rows with names, email addresses or phone numbers are rejected.
          </p>
        </Card>
        <Card title="Destination codes" subtitle="Use these in the destination column">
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
