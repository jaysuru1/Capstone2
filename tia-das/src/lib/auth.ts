import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { normalizeRole, type RoleCode } from "@/lib/roles";

export type CurrentAdmin = {
  id: string;
  email: string;
  fullName: string;
  position: string | null;
  role: RoleCode;
  status: "active" | "inactive" | "pending";
};

/** The signed-in user's administrator profile (once per request). */
export const getCurrentAdmin = cache(async (): Promise<CurrentAdmin | null> => {
  const supabase = await createClient();
  // getClaims verifies the signed session token (locally when the project
  // uses asymmetric JWT keys) instead of a round trip to Supabase Auth.
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return null;
  const { data } = await supabase
    .from("admin_profiles")
    .select("id, email, full_name, position, role_code, status")
    .eq("id", userId)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    email: data.email,
    fullName: data.full_name || data.email,
    position: data.position,
    role: normalizeRole(data.role_code),
    status: data.status,
  };
});

/** Use at the top of every protected page / action. */
export async function requireAdmin(allowed?: RoleCode[]): Promise<CurrentAdmin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (admin.status !== "active") redirect("/login?reason=inactive");
  if (allowed && !allowed.includes(admin.role)) redirect("/dashboard?denied=1");
  return admin;
}

/** For server actions: returns an error message instead of redirecting. */
export async function checkAdmin(allowed?: RoleCode[]): Promise<CurrentAdmin | string> {
  const admin = await getCurrentAdmin();
  if (!admin || admin.status !== "active") return "Your session has expired. Please sign in again.";
  if (allowed && !allowed.includes(admin.role)) return "You do not have permission to perform this action.";
  return admin;
}
