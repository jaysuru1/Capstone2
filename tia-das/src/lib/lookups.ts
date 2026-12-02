import "server-only";
import { createClient } from "@/lib/supabase/server";

export type Option = { id: string; name: string };

export async function getDestinationOptions(includeArchived = false): Promise<Option[]> {
  const supabase = await createClient();
  let q = supabase.from("destinations").select("id, name").order("name");
  if (!includeArchived) q = q.is("archived_at", null);
  const { data } = await q;
  return (data ?? []) as Option[];
}

export async function getSourceOptions(): Promise<Option[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("data_sources").select("id, name").eq("is_active", true).order("name");
  return (data ?? []) as Option[];
}

/** Removes characters that would break a PostgREST filter expression. */
export function sanitizeSearch(q: string | undefined | null): string {
  return (q ?? "").replace(/[,()*%\\:"']/g, " ").trim().slice(0, 100);
}

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
