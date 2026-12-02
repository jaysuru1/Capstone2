/** Role capabilities. Mirrors the SQL helper functions; the database is the
 *  real enforcement point, this only decides what the UI shows. */
export type RoleCode = "admin" | "encoder" | "viewer";

export const ROLE_LABELS: Record<RoleCode, string> = {
  admin: "Tourism Administrator",
  encoder: "Data Encoder",
  viewer: "Viewer / Analyst",
};

/** Only Data Encoders add, edit, archive or restore records. */
export const canWrite = (r: RoleCode) => r === "encoder";
/** Tourism Administrators verify or reject records. */
export const canVerify = (r: RoleCode) => r === "admin";
/** Tourism Administrators manage accounts, data sources and settings. */
export const canManageAdmins = (r: RoleCode) => r === "admin";

/** Old databases may still store "super_admin" (before migration 6).
 *  Treat it as Tourism Administrator so the account keeps full access. */
export function normalizeRole(code: string | null | undefined): RoleCode {
  if (code === "super_admin" || code === "admin") return "admin";
  if (code === "encoder") return "encoder";
  return "viewer";
}
