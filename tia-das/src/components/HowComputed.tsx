import type { ReactNode } from "react";
import { Info } from "lucide-react";

/** Collapsible "How is this computed?" note for panelists and new users. */
export function HowComputed({ title = "How is this computed?", children }: { title?: string; children: ReactNode }) {
  return (
    <details className="no-print mt-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-600">
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
        <Info className="h-3.5 w-3.5" aria-hidden /> {title}
      </summary>
      <div className="mt-2 space-y-1.5 leading-relaxed">{children}</div>
    </details>
  );
}
