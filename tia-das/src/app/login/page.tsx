import type { Metadata } from "next";
import { BarChart3, Leaf, ShieldCheck, Sparkles } from "lucide-react";
import { redirect } from "next/navigation";
import { LoginForm } from "./LoginForm";
import { getCurrentAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const current = await getCurrentAdmin();
  if (current?.status === "active") redirect("/dashboard");
  const nextParam = typeof sp.next === "string" ? sp.next : "/dashboard";
  const notice =
    sp.reason === "inactive"
      ? "Your account is not active. Sign in again after a Tourism Administrator activates it."
      : undefined;

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-navy-900 p-10 text-white lg:flex">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-sky-brand/20 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-teal-brand/25 blur-3xl" aria-hidden />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-brand">CONNECT-DAET.ph · Subsystem 10</p>
          <h1 className="mt-4 text-3xl font-semibold leading-tight">
            Daet Tourism Impact Assessment
            <br />
            and Data Analytics System
          </h1>
          <p className="mt-4 max-w-md text-sm text-slate-300">
            Centralized monitoring of the economic, social, environmental and governance impacts of tourism for the
            Municipal Tourism, Culture and Arts Office of Daet, Camarines Norte.
          </p>
        </div>
        <ul className="relative grid max-w-md grid-cols-2 gap-4 text-sm text-slate-200">
          <li className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-sky-brand" /> Impact dashboards</li>
          <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-sky-brand" /> AI-assisted analysis</li>
          <li className="flex items-center gap-2"><Leaf className="h-4 w-4 text-sky-brand" /> Sustainability indicators</li>
          <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-sky-brand" /> Audited, secure records</li>
        </ul>
      </div>
      <div className="flex items-center justify-center bg-surface px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-brand">CONNECT-DAET.ph</p>
            <p className="mt-1 text-xl font-semibold text-navy-900">TIA-DAS</p>
          </div>
          <h2 className="text-2xl font-semibold text-navy-900">Administrator sign in</h2>
          <p className="mb-6 mt-1 text-sm text-slate-600">Authorized MTCAO personnel only. All access is logged.</p>
          <LoginForm next={nextParam} notice={notice} />
          <p className="mt-8 text-xs text-slate-500">
            Accounts are created by a Tourism Administrator. Forgot your password? Ask a Tourism Administrator to reset it.
          </p>
        </div>
      </div>
    </div>
  );
}
