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
