import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABELS, type RoleCode } from "@/lib/roles";
import { dateTime } from "@/lib/format";
import { Badge, Card, PageHeader, StatusBadge, Table, btn, td, th } from "@/components/ui";
import { CreateAdminForm, DeleteAccountForm, ResetPasswordForm } from "./AdminForms";
import { updateAdminAccessAction } from "./actions";

export const metadata: Metadata = { title: "Administrator Management" };

export default async function AdminsPage() {
  const me = await requireAdmin(["super_admin"]);
  const supabase = await createClient();
  const [{ data: admins }, { data: roles }] = await Promise.all([
    supabase.from("admin_profiles").select("id, email, full_name, position, role_code, status, last_login_at, created_at").order("status").order("full_name"),
    supabase.from("admin_roles").select("code, name, description, can_write, can_verify, can_manage_admins").order("sort_order"),
  ]);
  const pending = (admins ?? []).filter((a) => a.status === "pending").length;

  return (
    <>
      <PageHeader
        title="Administrator Management"
        description="Accounts of authorized MTCAO personnel, their roles and account status. Role changes are enforced by the database and recorded in the audit log. To remove an employee, set their status to Inactive, then use Delete."
      />
      {pending > 0 && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {pending} account(s) are pending activation. Set a role and status “active” to grant access.
        </p>
      )}

      <Card title="Administrator accounts">
        <Table>
          <thead>
            <tr><th className={th}>Name</th><th className={th}>Role</th><th className={th}>Status</th><th className={th}>Last login</th><th className={th}>Manage access</th><th className={th}></th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(admins ?? []).map((a) => (
              <tr key={a.id}>
                <td className={td}>
                  <p className="font-medium text-slate-800">{a.full_name || "—"} {a.id === me.id && <Badge tone="teal">you</Badge>}</p>
                  <p className="text-xs text-slate-500">{a.email}{a.position ? ` · ${a.position}` : ""}</p>
                </td>
                <td className={td}>{ROLE_LABELS[a.role_code as RoleCode]}</td>
                <td className={td}><StatusBadge value={a.status} /></td>
                <td className={td + " text-xs"}>{dateTime(a.last_login_at)}</td>
                <td className={td}>
                  {a.id === me.id ? (
                    <span className="text-xs text-slate-500">You cannot change your own access.</span>
                  ) : (
                    <form action={updateAdminAccessAction.bind(null, a.id)} className="flex flex-wrap items-center gap-1.5">
                      <select name="role" defaultValue={a.role_code} aria-label={`Role for ${a.email}`} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs">
                        {(roles ?? []).map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                      </select>
                      <select name="status" defaultValue={a.status} aria-label={`Status for ${a.email}`} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs">
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="pending">Pending</option>
                      </select>
                      <button type="submit" className={btn.small}>Save</button>
                    </form>
                  )}
                </td>
                <td className={td}>
                  <div className="flex gap-1.5">
                    <Link href={`/audit-logs?actor_id=${a.id}`} className={btn.small}>Activity</Link>
                    {a.id !== me.id && <ResetPasswordForm id={a.id} />}
                    {a.id !== me.id && a.status !== "active" && <DeleteAccountForm id={a.id} email={a.email} name={a.full_name} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Create administrator account">
          <CreateAdminForm />
        </Card>
        <Card title="Roles and permissions">
          <Table>
            <thead><tr><th className={th}>Role</th><th className={th}>Add/edit</th><th className={th}>Verify</th><th className={th}>Admins</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(roles ?? []).map((r) => (
                <tr key={r.code}>
                  <td className={td}><p className="font-medium">{r.name}</p><p className="text-xs text-slate-500">{r.description}</p></td>
                  <td className={td}>{r.can_write ? "✓" : "—"}</td>
                  <td className={td}>{r.can_verify ? "✓" : "—"}</td>
                  <td className={td}>{r.can_manage_admins ? "✓" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="mt-2 text-xs text-slate-500">All roles can view dashboards, analytics, forecasts and reports. Audit logs are visible to administrators and super administrators.</p>
        </Card>
      </div>
    </>
  );
}
