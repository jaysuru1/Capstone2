"use client";

import { useEffect } from "react";

/** Catches errors in the protected-area layout (e.g. the session check). */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface px-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-navy-900">TIA-DAS could not load this page</h1>
        <p className="mt-2 text-sm text-slate-600">
          The server could not reach the database or is missing configuration. Try again in a moment. If it keeps
          happening, check the deployment logs on Vercel.
        </p>
        {digest && <p className="mt-2 text-xs text-slate-500">Reference: {digest}</p>}
        <div className="mt-5 flex gap-2">
          <button onClick={() => retry()} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">
            Try again
          </button>
          <a href="/login" className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Go to sign in
          </a>
        </div>
      </div>
    </div>
  );
}
