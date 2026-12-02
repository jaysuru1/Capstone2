import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  API_KEY_PREFIX, EVENT_SCHEMAS, EVENT_TABLE, EnvelopeSchema, hashApiKey, zodMessage, type EventType,
} from "@/lib/ingest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_EVENTS = 100;

type Result = { event_id: string | null; status: "accepted" | "duplicate" | "rejected" | "error"; record_id?: string; message?: string };

/**
 * CONNECT-DAET subsystem ingestion endpoint (TIA-DAS Subsystem 10).
 *
 * POST /api/analytics/ingest
 * Headers: Authorization: Bearer <subsystem API key>   (or x-api-key)
 * Body:    one event  { event_id, event_type, occurred_at?, data }
 *          or a batch { events: [ ... up to 100 ] }
 *
 * Every event is validated, de-duplicated by (source, event_id), logged in
 * import_logs and stored as a PENDING record for administrator verification.
 */
export async function POST(req: NextRequest) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;

  let admin: SupabaseClient;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Ingestion is not configured on this server." }, { status: 503 });
  }

  // ---- authenticate ----
  const auth = req.headers.get("authorization");
  const key = (auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7) : req.headers.get("x-api-key"))?.trim() ?? "";
  if (!key.startsWith(API_KEY_PREFIX) || key.length < 40 || key.length > 100) {
    await admin.from("import_logs").insert({ status: "rejected", message: "Missing or malformed API key", remote_ip: ip, completed_at: new Date().toISOString() });
    return NextResponse.json({ error: "Missing or invalid API key." }, { status: 401 });
  }
  const { data: source } = await admin
    .from("data_sources")
    .select("id, code, name, is_active")
    .eq("api_key_hash", hashApiKey(key))
    .maybeSingle();
  if (!source || !source.is_active) {
    await admin.from("import_logs").insert({
      data_source_id: source?.id ?? null, status: "rejected",
      message: source ? "Data source is inactive" : "Invalid API key", remote_ip: ip, completed_at: new Date().toISOString(),
    });
    return NextResponse.json({ error: source ? "This data source is inactive." : "Missing or invalid API key." }, { status: source ? 403 : 401 });
  }

  // ---- parse body ----
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return NextResponse.json({ error: `Body exceeds ${MAX_BODY_BYTES} bytes.` }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: `Body exceeds ${MAX_BODY_BYTES} bytes.` }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    await admin.from("import_logs").insert({ data_source_id: source.id, status: "rejected", message: "Body is not valid JSON", remote_ip: ip, completed_at: new Date().toISOString() });
    return NextResponse.json({ error: "Body must be valid JSON." }, { status: 400 });
  }
  const events: unknown[] =
    body && typeof body === "object" && Array.isArray((body as { events?: unknown }).events) ? (body as { events: unknown[] }).events : [body];
  if (events.length === 0 || events.length > MAX_EVENTS) {
    return NextResponse.json({ error: `Send between 1 and ${MAX_EVENTS} events.` }, { status: 400 });
  }

  // ---- process ----
  const destCache = new Map<string, string | null>();
  const resolveDest = async (slug?: string) => {
    if (!slug) return null;
    if (!destCache.has(slug)) {
      const { data } = await admin.from("destinations").select("id").eq("slug", slug).is("archived_at", null).maybeSingle();
      destCache.set(slug, data?.id ?? null);
    }
    return destCache.get(slug) ?? undefined;
  };

  const results: Result[] = [];
  for (const ev of events) {
    results.push(await processEvent(admin, source, ev, ip, resolveDest));
  }
  await admin.from("data_sources").update({ last_ingest_at: new Date().toISOString() }).eq("id", source.id);

  const summary = results.reduce<Record<string, number>>((s, r) => ((s[r.status] = (s[r.status] ?? 0) + 1), s), {});
  const ok = results.filter((r) => r.status === "accepted" || r.status === "duplicate").length;
  const status = ok === results.length ? 200 : ok === 0 ? 422 : 207;
  return NextResponse.json({ source: source.code, summary, results }, { status });
}

async function processEvent(
  admin: SupabaseClient,
  source: { id: string; code: string; name: string },
  ev: unknown,
  ip: string | null,
  resolveDest: (slug?: string) => Promise<string | null | undefined>,
): Promise<Result> {
  const now = () => new Date().toISOString();
  const env = EnvelopeSchema.safeParse(ev);
  const evId = typeof (ev as { event_id?: unknown })?.event_id === "string" ? String((ev as { event_id: string }).event_id).slice(0, 120) : null;
  const evType = typeof (ev as { event_type?: unknown })?.event_type === "string" ? String((ev as { event_type: string }).event_type).slice(0, 60) : null;

  const reject = async (message: string, logId?: string): Promise<Result> => {
    if (logId) {
      await admin.from("import_logs").update({ status: "rejected", message, completed_at: now() }).eq("id", logId);
    } else {
      // payload is NOT stored for rejected events (it may contain disallowed data)
      await admin.from("import_logs").insert({
        data_source_id: source.id, event_id: evId, event_type: evType, status: "rejected", message, remote_ip: ip, completed_at: now(),
      });
    }
    return { event_id: evId, status: "rejected", message };
  };

  if (!env.success) return reject(zodMessage(env.error));
  const { event_id, event_type, data } = env.data;
  const parsed = EVENT_SCHEMAS[event_type as EventType].safeParse(data);
  if (!parsed.success) return reject(zodMessage(parsed.error));
  const d = parsed.data as Record<string, unknown>;

  // Claim the event id (unique per source while processing/accepted)
  const { data: log, error: logErr } = await admin
    .from("import_logs")
    .insert({ data_source_id: source.id, event_id, event_type, status: "processing", payload: env.data, remote_ip: ip })
    .select("id")
    .single();
  if (logErr) {
    if (logErr.code === "23505") {
      const { data: prior } = await admin.from("import_logs").select("record_id")
        .eq("data_source_id", source.id).eq("event_id", event_id).eq("status", "accepted").maybeSingle();
      await admin.from("import_logs").insert({
        data_source_id: source.id, event_id, event_type, status: "duplicate",
        message: "Event already received; ignored", remote_ip: ip, completed_at: now(),
      });
      return { event_id, status: "duplicate", record_id: prior?.record_id ?? undefined, message: "Event already received; ignored." };
    }
    return { event_id, status: "error", message: "Could not log event." };
  }

  const destination_id = await resolveDest(d.destination as string | undefined);
  if (destination_id === undefined) return reject(`Unknown destination code '${d.destination}'`, log.id);

  const { destination: _omit, ...fields } = d;
  void _omit;
  const row: Record<string, unknown> = { ...fields, destination_id, data_source_id: source.id };
  const tag = `Imported from ${source.name} (event ${event_id})`;
  if (event_type === "tourist_arrivals" || event_type === "economic_activity") {
    row.notes = fields.notes ? `${fields.notes} — ${tag}` : tag;
  } else {
    row.notes = tag;
  }

  const table = EVENT_TABLE[event_type as EventType];
  const { data: rec, error: recErr } = await admin.from(table).insert(row).select("id").single();
  if (recErr) {
    const message = recErr.code === "23505"
      ? "A record for this date and destination from this source already exists"
      : recErr.message.slice(0, 500);
    await admin.from("import_logs").update({ status: recErr.code === "23505" || recErr.code === "23514" ? "rejected" : "error", message, completed_at: now() }).eq("id", log.id);
    return { event_id, status: recErr.code === "23505" || recErr.code === "23514" ? "rejected" : "error", message };
  }

  await admin.from("import_logs").update({ status: "accepted", record_table: table, record_id: rec.id, message: "Stored as pending record", completed_at: now() }).eq("id", log.id);
  return { event_id, status: "accepted", record_id: rec.id };
}

export function GET() {
  return NextResponse.json(
    {
      endpoint: "/api/analytics/ingest",
      method: "POST",
      auth: "Authorization: Bearer <subsystem API key>",
      event_types: Object.keys(EVENT_SCHEMAS),
      docs: "See the Data Sources page in TIA-DAS for payload examples.",
    },
    { status: 200 },
  );
}
