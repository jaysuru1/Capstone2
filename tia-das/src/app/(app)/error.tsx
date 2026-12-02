"use client";

import { Alert, btn } from "@/components/ui";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-16">
      <Alert tone="error" title="Something went wrong">
        <p>{error.message || "An unexpected error occurred while loading this page."}</p>
        {error.digest && <p className="mt-1 text-xs opacity-70">Reference: {error.digest}</p>}
      </Alert>
      <button onClick={reset} className={btn.primary + " mt-4"}>Try again</button>
    </div>
  );
}
