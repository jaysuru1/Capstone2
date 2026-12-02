import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseSecretKey, supabaseUrl } from "@/lib/env";

/**
 * Privileged client that bypasses RLS. Use ONLY in server code for:
 *  - the CONNECT-DAET ingestion endpoint (after API-key verification)
 *  - creating administrator auth accounts (after a super-admin check)
 */
export function createAdminClient() {
  const key = supabaseSecretKey();
  if (!key) {
    throw new Error("SUPABASE_SECRET_KEY is not configured on the server.");
  }
  return createClient(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
