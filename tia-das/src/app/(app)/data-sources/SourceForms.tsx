"use client";

import { useActionState, useState } from "react";
import { Copy, KeyRound, Loader2, Plus } from "lucide-react";
import { Alert, btn, input, label } from "@/components/ui";
import { createSourceAction, generateKeyAction, type KeyState, type SourceState } from "./actions";

export function CreateSourceForm() {
  const [state, action, pending] = useActionState<SourceState, FormData>(createSourceAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      {state.error && <div className="sm:col-span-2"><Alert tone="error">{state.error}</Alert></div>}
      {state.ok && <div className="sm:col-span-2"><Alert tone="success">{state.ok}</Alert></div>}
      <div>
        <label className={label} htmlFor="code">Code</label>
        <input id="code" name="code" required pattern="[a-z0-9_]{2,40}" placeholder="e.g. events" className={input} />
      </div>
      <div>
        <label className={label} htmlFor="name">Name</label>
        <input id="name" name="name" required maxLength={150} className={input} />
      </div>
      <div>
        <label className={label} htmlFor="source_type">Type</label>
        <select id="source_type" name="source_type" required className={input} defaultValue="subsystem">
          <option value="subsystem">CONNECT-DAET subsystem</option>
          <option value="manual">Manual encoding</option>
          <option value="survey">Survey</option>
          <option value="government_agency">Government agency</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div>
        <label className={label} htmlFor="subsystem_number">Subsystem no. (optional)</label>
        <input id="subsystem_number" name="subsystem_number" type="number" min={1} max={20} className={input} />
      </div>
      <div className="sm:col-span-2">
        <label className={label} htmlFor="description">Description</label>
        <input id="description" name="description" maxLength={1000} className={input} />
      </div>
      <div className="sm:col-span-2">
        <button className={btn.primary} disabled={pending} type="submit">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add data source
        </button>
      </div>
    </form>
  );
}

export function GenerateKeyForm({ id, hasKey }: { id: string; hasKey: boolean }) {
  const [state, action, pending] = useActionState<KeyState>(generateKeyAction.bind(null, id), {});
  const [copied, setCopied] = useState(false);
  if (state.key) {
    return (
      <div className="space-y-1">
        <Alert tone="warning" title="Copy this API key now — it will not be shown again">
          <div className="mt-1 flex items-center gap-2">
            <code className="break-all rounded bg-white px-2 py-1 text-xs text-slate-900">{state.key}</code>
            <button type="button" className={btn.small} onClick={() => navigator.clipboard.writeText(state.key!).then(() => setCopied(true))}>
              <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-1 text-xs">Give it securely to the subsystem team. Only a hash is stored in TIA-DAS.</p>
        </Alert>
      </div>
    );
  }
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (hasKey && !confirm("Generate a new key? The current key will stop working immediately.")) e.preventDefault();
      }}
    >
      {state.error && <p className="mb-1 text-xs text-red-600">{state.error}</p>}
      <button className={btn.small} disabled={pending} type="submit">
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
        {hasKey ? "Rotate key" : "Generate key"}
      </button>
    </form>
  );
}
