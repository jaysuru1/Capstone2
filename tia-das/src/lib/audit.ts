import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type AuditAction =
  | "login" | "logout" | "login_denied" | "password_changed" | "report_generated"
  | "report_exported" | "ai_analysis_generated" | "ai_analysis_failed" | "forecast_saved"
  | "api_key_generated" | "api_key_revoked" | "admin_account_created" | "demo_data_archived";

/** Writes an application event to the immutable audit log (via the
 *  log_event database function). Data changes are audited by triggers. */
export async function logEvent(
  supabase: SupabaseClient,
  action: AuditAction,
  entity = "system",
  entityId: string | null = null,
  details: Record<string, unknown> = {},
) {
  const { error } = await supabase.rpc("log_event", {
    p_action: action,
    p_entity: entity,
    p_entity_id: entityId,
    p_details: details,
  });
  if (error) console.error("audit log failed", action, error.message);
}
