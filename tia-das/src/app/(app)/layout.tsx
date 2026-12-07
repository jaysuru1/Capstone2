import type { ReactNode } from "react";
import { Shell } from "@/components/shell/Shell";
import { requireAdmin } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/roles";
import { getPendingCounts } from "@/lib/analytics/extras";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdmin();
  const badges = await getPendingCounts();
  return (
    <Shell badges={badges} user={{ name: admin.fullName, email: admin.email, role: admin.role, roleLabel: ROLE_LABELS[admin.role] }}>
      {children}
    </Shell>
  );
}
