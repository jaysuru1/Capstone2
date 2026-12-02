import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { MODULES, type ModuleKey } from "@/lib/modules/definitions";
import { addMonths, isValidIso, todayManila, truncate, resolvePeriod } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

const MAX_ROWS = 50000;
const PAGE = 1000;

/**
 * CSV export of records or report summaries.
 *   ?category=arrivals|economic|social|environmental|governance-indicators  → raw records
 *   ?category=summary                                                       → per-bucket summary
 *   &start=YYYY-MM-DD&end=YYYY-MM-DD
 * Requires an active administrator session; RLS applies to every query.
 */
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin || admin.status !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const category = sp.get("category") ?? "";
  const today = todayManila();
  const start = isValidIso(sp.get("start")) ? sp.get("start")! : addMonths(truncate(today, "month"), -11);
  const end = isValidIso(sp.get("end")) ? sp.get("end")! : today;
  const supabase = await createClient();
  let csv: string;
  let name: string;

  if (category === "summary") {
    const period = resolvePeriod({ period: "custom", start, end, grain: sp.get("grain") ?? undefined });
    const { rows } = await getPeriodAnalytics(period);
    const cols = ["bucket", "label", "arrivals", "local", "foreign", "revenue", "revenueDocumented", "revenueEstimated", "spending",
      "jobsDirect", "jobsIndirect", "satisfaction", "respondents", "participants", "waste", "recycled", "recyclingRate",
      "wastePerVisitor", "cleanliness", "water", "electricity"];
    csv = toCsv(cols, rows.map((r) => cols.map((c) => r[c])));
    name = `tiadas-summary-${period.start}-to-${period.end}.csv`;
  } else if (category in MODULES && category !== "destinations") {
    const mod = MODULES[category as ModuleKey];
    const dateCol = mod.dateField!;
    const cols = ["id", ...mod.fields.map((f) => f.name), "verification_status", "verification_note", "verified_at", "is_demo", "created_at", "updated_at"];
    const rows: Record<string, unknown>[] = [];
    for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
      const { data, error } = await supabase
        .from(mod.table)
        .select("*, destination:destinations(name), source:data_sources(name)")
        .is("archived_at", null)
        .gte(dateCol, start)
        .lte(dateCol, end)
        .order(dateCol)
        .order("id")
        .range(offset, offset + PAGE - 1);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    const headers = cols.map((c) => (c === "destination_id" ? "destination" : c === "data_source_id" ? "data_source" : c));
    csv = toCsv(
      [...headers, ...(category === "arrivals" ? ["total_count"] : [])],
      rows.map((r) => [
        ...cols.map((c) =>
          c === "destination_id"
            ? (r.destination as { name: string } | null)?.name ?? "Municipality-wide"
            : c === "data_source_id"
              ? (r.source as { name: string } | null)?.name ?? ""
              : r[c],
        ),
        ...(category === "arrivals" ? [r.total_count] : []),
      ]),
    );
    name = `tiadas-${category}-${start}-to-${end}.csv`;
  } else {
    return NextResponse.json({ error: "Unknown category" }, { status: 400 });
  }

  const note = "# TIA-DAS export. Rows with is_demo=true are DEMONSTRATION DATA, not official statistics.\r\n";
  await logEvent(supabase, "report_exported", "report", null, { category, start, end, format: "csv" });
  return new NextResponse("﻿" + note + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
