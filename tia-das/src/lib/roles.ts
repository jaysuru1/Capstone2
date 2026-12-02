/** Role capabilities. Mirrors the SQL helper functions; the database is the
 *  real enforcement point, this only decides what the UI shows. */
export type RoleCode = "super_admin" | "admin" | "encoder" | "viewer";

export const ROLE_LABELS: Record<RoleCode, string> = {
  super_admin: "Super Administrator",
  admin: "Tourism Administrator",
  encoder: "Data Encoder",
  viewer: "Viewer / Analyst",
};

export const canWrite = (r: RoleCode) => r === "super_admin" || r === "admin" || r === "encoder";
export const canVerify = (r: RoleCode) => r === "super_admin" || r === "admin";
export const canManageAdmins = (r: RoleCode) => r === "super_admin";
