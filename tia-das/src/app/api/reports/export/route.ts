import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAdmin } from "@/lib/auth";
import { logEvent } from "@/lib/audit";
import { MODULES, type ModuleKey } from "@/lib/modules/definitions";
import { addMonths, isValidIso, todayManila, truncate, resolvePeriod } from "@/lib/period";
import { getPeriodAnalytics } from "@/lib/analytics";
import { toCsv } from "@/lib/csv";
import { createTotals, totalForCsv } from "@/lib/modules/totals";
import { sanitizeSearch } from "@/lib/lookups";

export const dynamic = "force-dynamic";

const MAX_ROWS = 50000;
const PAGE = 1000;

/**
 * CSV export of records or report summaries.
 *   ?category=arrivals|economic|social|environmental|governance-indicators  → raw records
 *   ?category=summary                                                       → per-bucket summary
 *   &start=YYYY-MM-DD&end=YYYY-MM-DD
 *   Records only, same filters as the list page: &destination=<id> &status=pending|verified|rejected &q=<text>
 * The last row is a TOTAL row (sums; jobs and scores are averages).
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
    const { rows, snap } = await getPeriodAnalytics(period);
    const cols = ["bucket", "label", "arrivals", "local", "foreign", "revenue", "revenueDocumented", "revenueEstimated", "spending",
      "jobsDirect", "jobsIndirect", "satisfaction", "respondents", "participants", "waste", "recycled", "recyclingRate",
      "wastePerVisitor", "cleanliness", "water", "electricity"];
    // Whole-period figures, the same numbers as the report and dashboard
    const t: Record<string, number | null> = {
      arrivals: snap.arrivals.total, local: snap.arrivals.local, foreign: snap.arrivals.foreign,
      revenue: snap.economic.revenue, revenueDocumented: snap.economic.revenueDocumented,
      revenueEstimated: snap.economic.revenueEstimated, spending: snap.economic.spending,
      jobsDirect: snap.economic.jobsDirect, jobsIndirect: snap.economic.jobsIndirect,
      satisfaction: snap.social.satisfaction, respondents: snap.social.respondents, participants: snap.social.participants,
      waste: snap.environment.waste, recycled: snap.environment.recycled,
      recyclingRate: snap.environment.recyclingRate !== null ? snap.environment.recyclingRate * 100 : null,
      wastePerVisitor: snap.environment.wastePerVisitor, cleanliness: snap.environment.cleanliness,
      water: snap.environment.water, electricity: snap.environment.electricity,
    };
    const totalRow = cols.map((c) =>
      c === "bucket" ? "TOTAL" : c === "label" ? `${period.start} to ${period.end} (jobs = latest month; satisfaction, rates and cleanliness = period averages)` : totalForCsv(t[c]),
    );
    csv = toCsv(cols, [...rows.map((r) => cols.map((c) => r[c])), totalRow]);
    name = `tiadas-summary-${period.start}-to-${period.end}.csv`;
  } else if (category in MODULES && category !== "destinations") {
    const mod = MODULES[category as ModuleKey];
    const dateCol = mod.dateField!;
    const cols = ["id", ...mod.fields.map((f) => f.name), "verification_status", "verification_note", "verified_at", "is_demo", "created_at", "updated_at"];
    const status = sp.get("status");
    const dest = sp.get("destination");
    const q = sanitizeSearch(sp.get("q"));
    const rows: Record<string, unknown>[] = [];
    for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
      let query = supabase
        .from(mod.table)
        .select("*, destination:destinations(name), source:data_sources(name)")
        .is("archived_at", null)
        .gte(dateCol, start)
        .lte(dateCol, end);
      if (mod.hasVerification && status && ["pending", "verified", "rejected"].includes(status)) query = query.eq("verification_status", status);
      if (mod.hasDestination && dest && /^[0-9a-f-]{36}$/i.test(dest)) query = query.eq("destination_id", dest);
      if (q && mod.searchFields.length) query = query.or(mod.searchFields.map((f) => `${f}.ilike.%${q}%`).join(","));
      const { data, error } = await query
        .order(dateCol)
        .order("id")
        .range(offset, offset + PAGE - 1);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    const headers = cols.map((c) => (c === "destination_id" ? "destination" : c === "data_source_id" ? "data_source" : c));
    const extra = category === "arrivals" ? ["total_count"] : [];
    const acc = createTotals(category);
    const out: unknown[][] = rows.map((r) => [
        ...cols.map((c) =>
          c === "destination_id"
            ? (r.destination as { name: string } | null)?.name ?? "Municipality-wide"
            : c === "data_source_id"
              ? (r.source as { name: string } | null)?.name ?? ""
              : r[c],
        ),
        ...(category === "arrivals" ? [r.total_count] : []),
      ]);
    if (acc && rows.length) {
      rows.forEach((r) => acc.add(r));
      const t = acc.result();
      const avgCols = Object.entries(acc.spec).filter(([, x]) => x.agg === "avg").map(([k]) => k);
      out.push([...cols, ...extra].map((c, i) =>
        i === 0
          ? `TOTAL (${rows.length} ${rows.length === 1 ? "record" : "records"}${avgCols.length ? `; averages: ${avgCols.join(", ")}` : ""})`
          : c in acc.spec ? totalForCsv(t[c]) : "",
      ));
    }
    csv = toCsv([...headers, ...extra], out);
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
