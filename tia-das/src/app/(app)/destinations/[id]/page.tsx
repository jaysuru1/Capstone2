import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Banknote, CalendarDays, Globe2, Leaf, MapPin, Smile, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { formatDate, todayManila } from "@/lib/period";
import { getDestinationProfile } from "@/lib/analytics/extras";
import { humanize, num, pesoCompact } from "@/lib/format";
import { Alert, Card, PageHeader, StatusBadge, Table, btn, td, th } from "@/components/ui";
import { KpiCard } from "@/components/KpiCard";
import { HowComputed } from "@/components/HowComputed";
import { PrintButton } from "@/components/PrintButton";
import { COLORS, TimeSeriesChart } from "@/components/charts/Charts";

export const metadata: Metadata = { title: "Destination profile" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DestinationProfilePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const profile = await getDestinationProfile(id, todayManila());
  if (!profile) notFound();

  const { destination: d, totals: t, rows } = profile;
  const foreignShare = t.total > 0 ? (t.foreign / t.total) * 100 : null;
  const diversion = t.waste && t.waste > 0 && t.recycled !== null ? (t.recycled / t.waste) * 100 : null;
  const capacityUse = d.daily_capacity && t.avgDaily !== null ? (t.avgDaily / d.daily_capacity) * 100 : null;
  const hasEconomic = rows.some((r) => r.spending !== null || r.revenue !== null);
  const hasEnv = rows.some((r) => r.waste !== null || r.recycled !== null);
  const hasSocial = rows.some((r) => r.satisfaction !== null);

  return (
    <>
      <div className="no-print mb-3">
        <Link href="/destinations" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-navy-900">
          <ArrowLeft className="h-4 w-4" /> All destinations
        </Link>
      </div>
      <PageHeader
        title={d.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {humanize(d.category)}{d.barangay ? ` · Brgy. ${d.barangay}` : ""}</span>
            {d.daily_capacity ? <span>Daily capacity: {num(d.daily_capacity)} visitors</span> : null}
            <span>Period: {formatDate(profile.from)} – {formatDate(profile.to)}</span>
          </span>
        }
        actions={<PrintButton />}
      />
      {d.archived_at && <div className="mb-4"><Alert tone="warning">This destination is archived. Its past records are still shown.</Alert></div>}
      {profile.errors.length > 0 && <div className="mb-4"><Alert tone="error" title="Some data could not be loaded">{profile.errors[0]}</Alert></div>}
      {d.description && <p className="mb-4 max-w-3xl text-sm text-slate-600">{d.description}</p>}

      <section aria-label="Destination indicators" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total arrivals (12 months)" value={num(t.total)} icon={<Users className="h-4 w-4" />}
          sub={`${num(t.arrivalRecords)} records on ${num(t.daysReported)} reporting days`} />
        <KpiCard label="Foreign visitors" value={num(t.foreign)} icon={<Globe2 className="h-4 w-4" />} accent="violet"
          sub={foreignShare !== null ? `${foreignShare.toFixed(1)}% of arrivals · ${num(t.local)} local` : "No arrivals recorded"} />
        <KpiCard label="Average per reporting day" value={t.avgDaily !== null ? num(t.avgDaily) : "—"} icon={<CalendarDays className="h-4 w-4" />} accent="sky"
          sub={t.peakDay ? `Peak: ${num(t.peakDay.total)} on ${formatDate(t.peakDay.date)}${capacityUse !== null ? ` · ${capacityUse.toFixed(0)}% of capacity on average` : ""}` : "No arrivals recorded"} />
        <KpiCard label="Tourism revenue (12 months)" value={pesoCompact(t.revenue)} icon={<Banknote className="h-4 w-4" />} accent="teal"
          sub={t.spending !== null ? `Visitor spending ${pesoCompact(t.spending)}` : "No economic records for this destination"} />
        <KpiCard label="Visitor satisfaction" value={t.satisfaction !== null ? `${t.satisfaction.toFixed(2)} / 5` : "—"} icon={<Smile className="h-4 w-4" />} accent="emerald"
          sub={`${num(t.respondents)} respondents${t.participants !== null ? ` · ${num(t.participants)} community participants` : ""}`} />
        <KpiCard label="Waste generated (12 months)" value={t.waste !== null ? `${num(t.waste)} kg` : "—"} icon={<Leaf className="h-4 w-4" />} accent="amber"
          sub={diversion !== null ? `${diversion.toFixed(1)}% recycled / diverted` : "No environmental records"} />
        <KpiCard label="Site cleanliness" value={t.cleanliness !== null ? `${t.cleanliness.toFixed(2)} / 5` : "—"} icon={<Leaf className="h-4 w-4" />} accent="teal"
          sub="Average score of inspections" />
      </section>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card title="Monthly tourist arrivals" subtitle="Local and foreign visitors">
          <TimeSeriesChart data={rows} series={[
            { key: "local", label: "Local", color: COLORS.sky, type: "bar", stack: "a" },
            { key: "foreign", label: "Foreign", color: COLORS.violet, type: "bar", stack: "a" },
          ]} emptyMessage="No arrival records for this destination in the last 12 months." />
        </Card>
        <Card title="Economic impact" subtitle="Visitor spending and tourism revenue (₱) per month">
          <TimeSeriesChart data={rows} format="peso" series={[
            { key: "revenue", label: "Tourism revenue", color: COLORS.teal, type: "bar" },
            { key: "spending", label: "Visitor spending", color: COLORS.navy, type: "line" },
          ]} emptyMessage={hasEconomic ? undefined : "No economic records tied to this destination. Municipality-wide records are not shown here."} />
        </Card>
        <Card title="Visitor satisfaction" subtitle="Weighted average rating (1–5) per month">
          <TimeSeriesChart data={rows} format="rating" yDomain={[1, 5]} series={[
            { key: "satisfaction", label: "Satisfaction", color: COLORS.teal, type: "line" },
          ]} emptyMessage={hasSocial ? undefined : "No satisfaction ratings for this destination."} />
        </Card>
        <Card title="Waste management" subtitle="Waste generated and recycled (kg) per month">
          <TimeSeriesChart data={rows} format="kg" series={[
            { key: "waste", label: "Waste generated", color: COLORS.amber, type: "bar" },
            { key: "recycled", label: "Recycled / diverted", color: COLORS.teal, type: "bar" },
          ]} emptyMessage={hasEnv ? undefined : "No environmental records for this destination."} />
        </Card>
      </div>

      <Card className="mt-6" title="Latest arrival records" subtitle="Most recent entries for this destination, all review statuses"
        actions={<Link href={`/data/arrivals?destination=${d.id}`} className={btn.small}>Open in Tourist Arrivals →</Link>}>
        {profile.recent.length === 0 ? (
          <p className="text-sm text-slate-500">No arrival records yet.</p>
        ) : (
          <Table>
            <thead>
              <tr><th className={th}>Reporting date</th><th className={th}>Local</th><th className={th}>Foreign</th><th className={th}>Total</th><th className={th}>Review</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {profile.recent.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{formatDate(r.report_date)}</td>
                  <td className={td}>{num(r.local_count)}</td>
                  <td className={td}>{num(r.foreign_count)}</td>
                  <td className={td + " font-medium"}>{num(r.total_count)}</td>
                  <td className={td}><StatusBadge value={r.verification_status} /></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <HowComputed>
          <p>All figures cover the last 12 months up to today and leave out archived and rejected records; records still pending review are included.</p>
          <p><strong>Average per reporting day</strong> = total arrivals ÷ number of days with at least one arrival record. <strong>Capacity use</strong> compares that average with the destination&apos;s daily capacity.</p>
          <p><strong>Satisfaction</strong> is weighted by the number of respondents, so a survey of 200 people counts more than one of 10. <strong>Cleanliness</strong> is the simple average of inspection scores.</p>
          <p>Economic, social and environmental records entered as municipality-wide (no destination) are not counted here; they appear on the Dashboard.</p>
        </HowComputed>
      </Card>
    </>
  );
}
