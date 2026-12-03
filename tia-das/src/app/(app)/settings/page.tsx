import type { Metadata } from "next";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABELS, canVerify } from "@/lib/roles";
import { geminiConfig, supabaseSecretKey } from "@/lib/env";
import { num } from "@/lib/format";
import { Badge, Card, PageHeader, StatusBadge, btn } from "@/components/ui";
import { DemoDataForm, PasswordForm, ProfileForm, RestoreDemoDataForm } from "./SettingsForms";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const me = await requireAdmin();
  const supabase = await createClient();
  const tables = ["tourist_arrivals", "economic_records", "social_records", "environmental_records", "governance_indicators"];
  const [demoCounts, archivedDemoCounts, dest] = await Promise.all([
    Promise.all(tables.map((t) => supabase.from(t).select("id", { count: "exact", head: true }).eq("is_demo", true).is("archived_at", null))),
    Promise.all(tables.map((t) => supabase.from(t).select("id", { count: "exact", head: true }).eq("is_demo", true).not("archived_at", "is", null))),
    supabase.from("destinations").select("id", { count: "exact", head: true }).is("archived_at", null),
  ]);
  const demoTotal = demoCounts.reduce((s, r) => s + (r.count ?? 0), 0);
  const archivedDemoTotal = archivedDemoCounts.reduce((s, r) => s + (r.count ?? 0), 0);
  const ai = geminiConfig();

  return (
    <>
      <PageHeader title="Settings" description="Your account, destinations and system configuration." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="My profile" subtitle={`${me.email} · ${ROLE_LABELS[me.role]}`}>
          <ProfileForm fullName={me.fullName} position={me.position} />
        </Card>
        <Card title="Change password">
          <PasswordForm />
        </Card>
        <Card title="Tourism destinations" subtitle={`${num(dest.count ?? 0)} active destinations`}>
          <p className="mb-3 text-sm text-slate-600">
            Manage destinations monitored by TIA-DAS, their codes (used by subsystems in the ingest API) and assessed daily carrying capacity (used to compute visitor pressure).
          </p>
          <Link href="/data/destinations" className={btn.primary}><MapPin className="h-4 w-4" /> Manage destinations</Link>
          {!canVerify(me.role) && <p className="mt-2 text-xs text-slate-500">Only administrators can add or edit destinations.</p>}
        </Card>
        <Card title="System configuration">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt>Gemini AI analysis</dt><dd>{ai.apiKey ? <StatusBadge value="active" /> : <Badge tone="amber">Not configured</Badge>}</dd></div>
            <div className="flex justify-between"><dt>AI model</dt><dd className="font-mono text-xs">{ai.model}</dd></div>
            <div className="flex justify-between"><dt>Subsystem ingestion & account creation</dt><dd>{supabaseSecretKey() ? <StatusBadge value="active" /> : <Badge tone="amber">Secret key missing</Badge>}</dd></div>
            <div className="flex justify-between"><dt>Time zone</dt><dd>Asia/Manila</dd></div>
          </dl>
        </Card>
        {me.role === "admin" && (
          <Card title="Demonstration data" subtitle={`${num(demoTotal)} active · ${num(archivedDemoTotal)} archived demonstration records`}>
            <p className="mb-3 text-sm text-slate-600">
              Demonstration records are synthetic sample data, clearly labelled in every screen and export. Archive them before the system is used for official monitoring. Archived records stay in the database (for audit) but are excluded from analytics.
            </p>
            {demoTotal > 0 ? <DemoDataForm /> : <p className="text-sm text-emerald-700">No active demonstration data.</p>}
            {archivedDemoTotal > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <p className="mb-3 text-sm text-slate-600">
                  Bring back the {num(archivedDemoTotal)} archived demonstration records so they appear in lists, charts and reports again.
                </p>
                <RestoreDemoDataForm />
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
