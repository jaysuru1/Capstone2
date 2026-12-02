"use client";

/** Last-resort error screen if the root layout itself fails. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#f4f6f9", color: "#0f172a", margin: 0 }}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ maxWidth: 460, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 24 }}>
            <h1 style={{ fontSize: 18, margin: 0, color: "#0b2545" }}>TIA-DAS ran into a problem</h1>
            <p style={{ fontSize: 14, color: "#475569", lineHeight: 1.5 }}>
              Please try again. If it keeps happening, check the deployment logs on Vercel.
            </p>
            {digest && <p style={{ fontSize: 12, color: "#64748b" }}>Reference: {digest}</p>}
            <button
              onClick={() => retry()}
              style={{ background: "#0b2545", color: "#fff", border: 0, borderRadius: 6, padding: "8px 16px", fontSize: 14, cursor: "pointer" }}
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
