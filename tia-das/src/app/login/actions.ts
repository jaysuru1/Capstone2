"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logEvent } from "@/lib/audit";
import { EMAIL_RE } from "@/lib/validation";

export type LoginState = { error?: string; email?: string };

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const nextRaw = String(form.get("next") ?? "/dashboard");
  // only allow same-site relative redirects
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/dashboard";

  if (!EMAIL_RE.test(email) || email.length > 254) return { error: "Enter a valid email address.", email };
  if (!password) return { error: "Enter your password.", email };

  const supabase = await createClient();
  await supabase.auth.signOut(); // clear any stale or inactive session first

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    // Same message for wrong email or password (no account enumeration)
    return { error: "Invalid email or password.", email };
  }

  const { data: profile } = await supabase
    .from("admin_profiles")
    .select("status")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile || profile.status !== "active") {
    await logEvent(supabase, "login_denied", "auth", data.user.id, { reason: profile ? profile.status : "no_profile" });
    await supabase.auth.signOut();
    return {
      error:
        profile?.status === "pending"
          ? "Your account is awaiting activation by a Tourism Administrator."
          : "Your account is not active. Contact the system administrator.",
      email,
    };
  }

  await logEvent(supabase, "login", "auth", data.user.id);
  redirect(next);
}

export async function logoutAction() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) await logEvent(supabase, "logout", "auth", data.user.id);
  await supabase.auth.signOut();
  redirect("/login");
}
