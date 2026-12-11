import Link from "next/link";
import { Archive, Pencil, RotateCcw } from "lucide-react";
import { archiveRecord, restoreRecord } from "@/app/(app)/data/actions";
import { btn, input } from "@/components/ui";

/** Per-row actions. Plain forms + server actions: work without client JS. */
export function RowActions({
  moduleKey,
  id,
  archived,
  canWrite,
}: {
  moduleKey: string;
  id: string;
  archived: boolean;
  canWrite: boolean;
}) {
  if (archived) {
    return canWrite ? (
      <form action={restoreRecord.bind(null, moduleKey, id)}>
        <button className={btn.small} type="submit">
          <RotateCcw className="h-3.5 w-3.5" /> Restore
        </button>
      </form>
    ) : null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {canWrite && (
        <Link href={`/data/${moduleKey}/${id}`} className={btn.small}>
          <Pencil className="h-3.5 w-3.5" /> Edit
        </Link>
      )}
      {canWrite && (
        <details className="relative">
          <summary className={btn.small + " cursor-pointer list-none"}>
            <Archive className="h-3.5 w-3.5" /> Archive
          </summary>
          <form
            action={archiveRecord.bind(null, moduleKey, id)}
            className="absolute right-0 z-20 mt-1 w-64 space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg"
          >
            <label className="block text-xs font-medium text-slate-700" htmlFor={`arc-${id}`}>
              Reason (e.g. outdated, incorrect, duplicate)
            </label>
            <input id={`arc-${id}`} name="reason" required minLength={3} maxLength={500} className={input} />
            <p className="text-[11px] text-slate-500">Archived records are excluded from analytics but kept for audit.</p>
            <button className={btn.danger + " w-full"} type="submit">
              Archive record
            </button>
          </form>
        </details>
      )}
    </div>
  );
}
