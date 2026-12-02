import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <p className="text-sm font-semibold text-teal-700">404</p>
      <h1 className="text-2xl font-semibold text-navy-900">Page not found</h1>
      <Link href="/dashboard" className="text-sm text-navy-700 underline">Back to dashboard</Link>
    </div>
  );
}
