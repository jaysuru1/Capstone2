"use client";

import { useEffect } from "react";
import { Alert, btn } from "@/components/ui";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const err = error instanceof Error ? (error as Error & { digest?: string }) : null;
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl py-16">
      <Alert tone="error" title="Something went wrong">
        <p>{err?.message || "An unexpected error occurred while loading this page."}</p>
        {err?.digest && <p className="mt-1 text-xs opacity-70">Reference: {err.digest}</p>}
      </Alert>
      <button onClick={() => retry()} className={btn.primary + " mt-4"}>Try again</button>
    </div>
  );
}
