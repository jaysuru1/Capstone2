"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Loader2, Save } from "lucide-react";
import type { FieldDef } from "@/lib/modules/definitions";
import type { FormState } from "@/app/(app)/data/actions";
import { Alert, btn, cx, input, label } from "@/components/ui";

type Option = { id: string; name: string };

export function RecordForm({
  fields,
  defaults,
  destinations,
  sources,
  action,
  cancelHref,
  maxDate,
  submitLabel,
}: {
  fields: FieldDef[];
  defaults: Record<string, unknown>;
  destinations: Option[];
  sources: Option[];
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  cancelHref: string;
  maxDate: string;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const err = state.errors ?? {};
  const current: Record<string, unknown> = state.values ?? defaults;

  return (
    <form action={formAction} className="space-y-5" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `f-${f.name}`;
          const dv = current[f.name];
          const defaultValue = dv === null || dv === undefined ? "" : String(dv);
          const invalid = Boolean(err[f.name]);
          const common = {
            id,
            name: f.name,
            required: f.required,
            defaultValue,
            "aria-invalid": invalid || undefined,
            "aria-describedby": invalid ? `${id}-err` : f.help ? `${id}-help` : undefined,
            className: cx(input, invalid && "border-red-400 focus:border-red-500 focus:ring-red-200"),
          };
          let control;
          switch (f.type) {
            case "textarea":
              control = <textarea {...common} rows={3} maxLength={f.maxLength} placeholder={f.placeholder} />;
              break;
            case "select":
              control = (
                <select {...common}>
                  <option value="">{f.required ? "Select…" : "— None —"}</option>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              );
              break;
            case "destination":
            case "source": {
              const opts = f.type === "destination" ? destinations : sources;
              control = (
                <select {...common}>
                  <option value="">
                    {f.required ? "Select…" : f.type === "source" ? "MTCAO Manual Encoding (default)" : "— Municipality-wide —"}
                  </option>
                  {opts.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              );
              break;
            }
            case "date":
              control = <input {...common} type="date" max={maxDate} min="2000-01-01" />;
              break;
            case "int":
            case "decimal":
              control = (
                <input
                  {...common}
                  type="number"
                  inputMode={f.type === "int" ? "numeric" : "decimal"}
                  min={f.min ?? 0}
                  max={f.max}
                  step={f.type === "int" ? "1" : f.step ?? "any"}
                />
              );
              break;
            default:
              control = <input {...common} type="text" maxLength={f.maxLength} placeholder={f.placeholder} />;
          }
          return (
            <div key={f.name} className={f.wide ? "sm:col-span-2" : ""}>
              <label htmlFor={id} className={label}>
                {f.label}
                {f.required && <span className="ml-0.5 text-red-600" aria-hidden>*</span>}
              </label>
              {control}
              {invalid ? (
                <p id={`${id}-err`} className="mt-1 text-xs text-red-600">
                  {err[f.name]}
                </p>
              ) : (
                f.help && (
                  <p id={`${id}-help`} className="mt-1 text-xs text-slate-500">
                    {f.help}
                  </p>
                )
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2 border-t border-slate-100 pt-4">
        <button type="submit" disabled={pending} className={btn.primary}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {pending ? "Saving…" : submitLabel}
        </button>
        <Link href={cancelHref} className={btn.secondary}>
          Cancel
        </Link>
        <p className="ml-auto text-xs text-slate-500">
          <span className="text-red-600">*</span> required
        </p>
      </div>
    </form>
  );
}
