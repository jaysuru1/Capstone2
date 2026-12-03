"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Alert, btn, input, label } from "@/components/ui";
import { archiveDemoDataAction, restoreDemoDataAction, changePasswordAction, updateProfileAction, type SettingsState } from "./actions";

function Msg({ s }: { s: SettingsState }) {
  return (
    <>
      {s.error && <Alert tone="error">{s.error}</Alert>}
      {s.ok && <Alert tone="success">{s.ok}</Alert>}
    </>
  );
}

export function ProfileForm({ fullName, position }: { fullName: string; position: string | null }) {
  const [s, action, pending] = useActionState<SettingsState, FormData>(updateProfileAction, {});
  return (
    <form action={action} className="space-y-3">
      <Msg s={s} />
      <div>
        <label className={label} htmlFor="full_name">Full name</label>
        <input id="full_name" name="full_name" defaultValue={fullName} required maxLength={120} className={input} />
      </div>
      <div>
        <label className={label} htmlFor="position">Position</label>
        <input id="position" name="position" defaultValue={position ?? ""} maxLength={120} className={input} />
      </div>
      <button className={btn.primary} disabled={pending}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} Save profile</button>
    </form>
  );
}

export function PasswordForm() {
  const [s, action, pending] = useActionState<SettingsState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="space-y-3">
      <Msg s={s} />
      <div>
        <label className={label} htmlFor="current">Current password</label>
        <input id="current" name="current" type="password" required autoComplete="current-password" className={input} />
      </div>
      <div>
        <label className={label} htmlFor="password">New password</label>
        <input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" className={input} />
        <p className="mt-1 text-xs text-slate-500">At least 12 characters with uppercase, lowercase, a number and a symbol.</p>
      </div>
      <div>
        <label className={label} htmlFor="confirm">Confirm new password</label>
        <input id="confirm" name="confirm" type="password" required minLength={12} autoComplete="new-password" className={input} />
      </div>
      <button className={btn.primary} disabled={pending}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} Change password</button>
    </form>
  );
}

export function DemoDataForm() {
  const [s, action, pending] = useActionState<SettingsState, FormData>(archiveDemoDataAction, {});
  return (
    <form action={action} className="space-y-3">
      <Msg s={s} />
      <div>
        <label className={label} htmlFor="confirm-demo">Type <code>ARCHIVE DEMO DATA</code> to confirm</label>
        <input id="confirm-demo" name="confirm" required className={input} autoComplete="off" />
      </div>
      <button className={btn.danger} disabled={pending}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} Archive all demonstration data</button>
    </form>
  );
}

export function RestoreDemoDataForm() {
  const [s, action, pending] = useActionState<SettingsState, FormData>(restoreDemoDataAction, {});
  return (
    <form action={action} className="space-y-3">
      <Msg s={s} />
      <div>
        <label className={label} htmlFor="confirm-restore-demo">Type <code>RESTORE DEMO DATA</code> to confirm</label>
        <input id="confirm-restore-demo" name="confirm" required className={input} autoComplete="off" />
      </div>
      <button className={btn.primary} disabled={pending}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} Restore all demonstration data</button>
    </form>
  );
}
