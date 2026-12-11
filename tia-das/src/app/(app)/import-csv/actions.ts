"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCsvImportType } from "@/lib/csv-import";
import { checkRowsAgainstDb, importRows, parseCsvRows, type CsvRowStatus } from "@/lib/csv-import-server";

export type CsvImportInput = { sourceId: string; type: string; fileName: string; csv: string };

export type CsvResultRow = { row: number; status: CsvRowStatus; message?: string; cells: Record<string, string> };

export type CsvImportResult = {
  error?: string;
  committed?: boolean;
  moduleKey?: string;
  counts?: Record<CsvRowStatus, number>;
  rows?: CsvResultRow[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function run(input: CsvImportInput, commit: boolean): Promise<CsvImportResult> {
  // Only Data Encoders add records (the database enforces the same rule).
  const user = await checkAdmin(["encoder"]);
  if (typeof user === "string") return { error: user };

  const type = getCsvImportType(input?.type);
  if (!type) return { error: "Choose the type of data in the file." };
  if (typeof input.sourceId !== "string" || !UUID_RE.test(input.sourceId)) return { error: "Choose the data source (subsystem) the file came from." };
  if (typeof input.csv !== "string") return { error: "Choose a CSV file." };

  const db = await createClient();
  const { data: source } = await db.from("data_sources").select("id, name, code, is_active").eq("id", input.sourceId).maybeSingle();
  if (!source) return { error: "Unknown data source." };
  if (!source.is_active) return { error: `${source.name} is inactive. Ask the Tourism Administrator to activate it first.` };

  let logs: SupabaseClient;
  try {
    logs = createAdminClient();
  } catch {
    return { error: "CSV import is not configured on this server (SUPABASE_SECRET_KEY is missing)." };
  }

  const { error, rows } = parseCsvRows(type, input.csv);
  if (error) return { error };
  await checkRowsAgainstDb(type, rows, source, db, logs);

  if (commit) {
    if (!rows.some((r) => r.status === "ready")) return { error: "There are no valid new rows to import." };
    await importRows(type, rows, source, String(input.fileName ?? ""), db, logs);
    revalidatePath(`/data/${type.moduleKey}`);
    revalidatePath("/dashboard");
    revalidatePath("/governance");
    revalidatePath("/import-logs");
    revalidatePath("/", "layout");
  }

  const counts: Record<CsvRowStatus, number> = { ready: 0, imported: 0, duplicate: 0, error: 0 };
  for (const r of rows) counts[r.status]++;
  return {
    committed: commit,
    moduleKey: type.moduleKey,
    counts,
    rows: rows.map(({ row, status, message, cells }) => ({ row, status, message, cells })),
  };
}

/** Checks the file and shows what would be imported. Saves nothing. */
export async function previewCsvImport(input: CsvImportInput): Promise<CsvImportResult> {
  return run(input, false);
}

/** Re-checks the file and imports the valid rows as pending records. */
export async function commitCsvImport(input: CsvImportInput): Promise<CsvImportResult> {
  return run(input, true);
}
