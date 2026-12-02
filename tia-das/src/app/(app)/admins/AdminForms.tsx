"use client";

import { useActionState } from "react";
import { KeyRound, Loader2, UserPlus } from "lucide-react";
import { Alert, btn, input, label } from "@/components/ui";
import { createAdminAccountAction, resetPasswordAction, type AdminFormState } from "./actions";

const PW_HELP = "At least 12 characters with uppercase, lowercase, a number and a symbol.";

export function CreateAdminForm() {
  const [state, action, pending] = useActionState<AdminFormState, FormData>(createAdminAccountAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" autoComplete="off">
      {state.error && <div className="sm:col-span-2"><Alert tone="error">{state.error}</Alert></div>}
      {state.ok && <div className="sm:col-span-2"><Alert tone="success">{state.ok}</Alert></div>}
      <div>
        <label className={label} htmlFor="a-email">Email</label>
        <input id="a-email" name="email" type="email" required className={input} />
      </div>
      <div>
        <label className={label} htmlFor="a-name">Full name</label>
        <input id="a-name" name="full_name" required maxLength={120} className={input} />
      </div>
      <div>
        <label className={label} htmlFor="a-pos">Position (optional)</label>
        <input id="a-pos" name="position" maxLength={120} className={input} placeholder="e.g. Tourism Operations Officer" />
      </div>
      <div>
        <label className={label} htmlFor="a-role">Role</label>
        <select id="a-role" name="role" required defaultValue="encoder" className={input}>
          <option value="viewer">Viewer / Analyst — read only</option>
          <option value="encoder">Data Encoder — add/edit records</option>
          <option value="admin">Tourism Administrator — verify, manage sources</option>
          <option value="super_admin">Super Administrator — full access</option>
        </select>
      </div>
      <div>
        <label className={label} htmlFor="a-pw">Temporary password</label>
        <input id="a-pw" name="password" type="password" required minLength={12} autoComplete="new-password" className={input} aria-describedby="pw-help" />
      </div>
      <div>
        <label className={label} htmlFor="a-pw2">Confirm password</label>
        <input id="a-pw2" name="confirm" type="password" required minLength={12} autoComplete="new-password" className={input} />
      </div>
      <p id="pw-help" className="text-xs text-slate-500 sm:col-span-2">{PW_HELP}</p>
      <div className="sm:col-span-2">
        <button className={btn.primary} disabled={pending} type="submit">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Create administrator
        </button>
      </div>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<AdminFormState, FormData>(resetPasswordAction.bind(null, id), {});
  return (
    <details className="relative">
      <summary className={btn.small + " cursor-pointer list-none"}>
        <KeyRound className="h-3.5 w-3.5" /> Reset password
      </summary>
      <form action={action} className="absolute right-0 z-20 mt-1 w-72 space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
        {state.error && <p className="text-xs text-red-600">{state.error}</p>}
        {state.ok && <p className="text-xs text-emerald-700">{state.ok}</p>}
        <label className="block text-xs font-medium text-slate-700" htmlFor={`pw-${id}`}>New temporary password</label>
        <input id={`pw-${id}`} name="password" type="password" required minLength={12} autoComplete="new-password" className={input} />
        <p className="text-[11px] text-slate-500">{PW_HELP}</p>
        <button className={btn.primary + " w-full"} disabled={pending} type="submit">Set password</button>
      </form>
    </details>
  );
}
