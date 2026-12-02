import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getModule } from "@/lib/modules/definitions";
import { getDestinationOptions, getSourceOptions } from "@/lib/lookups";
import { todayManila } from "@/lib/period";
import { dateTime } from "@/lib/format";
import { Alert, Badge, Card, PageHeader, StatusBadge } from "@/components/ui";
import { RecordForm } from "@/components/records/RecordForm";
import { saveRecord } from "../../actions";

export default async function EditRecordPage({ params }: PageProps<"/data/[module]/[id]">) {
  const { module, id } = await params;
  const mod = getModule(module);
  if (!mod || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireAdmin(mod.writeRoles);

  const supabase = await createClient();
  const { data: row } = await supabase.from(mod.table).select("*").eq("id", id).maybeSingle();
  if (!row) notFound();
  const [destinations, sources] = await Promise.all([getDestinationOptions(true), getSourceOptions()]);

  return (
    <>
      <Link href={`/data/${mod.key}`} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-navy-800">
        <ArrowLeft className="h-4 w-4" /> Back to {mod.title}
      </Link>
      <PageHeader
        title={`Edit ${mod.singular}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {mod.hasVerification && <StatusBadge value={row.verification_status} />}
            {row.is_demo && <Badge tone="amber">Demonstration data</Badge>}
            <span className="text-xs text-slate-500">
              Created {dateTime(row.created_at)} · Last updated {dateTime(row.updated_at)}
            </span>
          </span>
        }
      />
      <div className="max-w-4xl space-y-4">
        {row.archived_at ? (
          <Alert tone="warning" title="This record is archived">
            Archived records are read-only. Restore it from the archived list to edit.
          </Alert>
        ) : (
          mod.hasVerification &&
          row.verification_status !== "pending" && (
            <Alert tone="info">Saving changes returns this record to pending review so an administrator can re-verify it.</Alert>
          )
        )}
        {!row.archived_at && (
          <Card>
            <RecordForm
              fields={mod.fields}
              defaults={row}
              destinations={destinations}
              sources={sources}
              action={saveRecord.bind(null, mod.key, id)}
              cancelHref={`/data/${mod.key}`}
              maxDate={todayManila()}
              submitLabel="Save changes"
            />
          </Card>
        )}
      </div>
    </>
  );
}
