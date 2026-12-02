import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getModule } from "@/lib/modules/definitions";
import { getDestinationOptions, getSourceOptions } from "@/lib/lookups";
import { todayManila } from "@/lib/period";
import { Card, PageHeader } from "@/components/ui";
import { RecordForm } from "@/components/records/RecordForm";
import { saveRecord } from "../../actions";

export default async function NewRecordPage({ params }: PageProps<"/data/[module]/new">) {
  const mod = getModule((await params).module);
  if (!mod) notFound();
  await requireAdmin(mod.writeRoles);
  const [destinations, sources] = await Promise.all([getDestinationOptions(), getSourceOptions()]);
  const today = todayManila();
  const defaults: Record<string, unknown> = {};
  if (mod.dateField === "report_date") defaults.report_date = today;
  if (mod.key === "arrivals") {
    defaults.local_count = 0;
    defaults.foreign_count = 0;
  }
  if (mod.key === "economic") defaults.data_basis = "estimated";
  if (mod.key === "governance-indicators") defaults.compliance_status = "not_assessed";

  return (
    <>
      <Link href={`/data/${mod.key}`} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-navy-800">
        <ArrowLeft className="h-4 w-4" /> Back to {mod.title}
      </Link>
      <PageHeader title={`Add ${mod.singular}`} description={mod.description} />
      <Card className="max-w-4xl">
        <RecordForm
          fields={mod.fields}
          defaults={defaults}
          destinations={destinations}
          sources={sources}
          action={saveRecord.bind(null, mod.key, null)}
          cancelHref={`/data/${mod.key}`}
          maxDate={today}
          submitLabel={`Save ${mod.singular}`}
        />
      </Card>
    </>
  );
}
