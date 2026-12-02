import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC_PATHS = ["/login"];

/** Shown instead of a crash when the deployment is missing its Supabase settings. */
function notConfigured(missing: string[]) {
  const items = missing.map((m) => `<li><code>${m}</code></li>`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TIA-DAS is not configured</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f6f9;color:#0f172a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px}
main{max-width:560px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px}h1{font-size:20px;margin:0 0 8px;color:#0b2545}
code{background:#f1f5f9;padding:1px 6px;border-radius:4px}li{margin:4px 0}p{line-height:1.5}</style></head>
<body><main><h1>TIA-DAS is not configured yet</h1>
<p>The server is missing these environment variables:</p><ul>${items}</ul>
<p>On Vercel open <b>Project &rsaquo; Settings &rsaquo; Environment Variables</b>, add them (see <code>.env.example</code>), then <b>redeploy</b>. Variables starting with <code>NEXT_PUBLIC_</code> only take effect after a new build.</p>
</main></body></html>`;
  return new NextResponse(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * Runs before every page request: refreshes the Supabase session cookie
 * and sends signed-out visitors to /login. Real authorization is enforced
 * again in each page (requireAdmin) and in the database (RLS).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    const missing: string[] = [];
    if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
    if (!key) missing.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    return notConfigured(missing);
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // A wrong URL/key or a Supabase outage must not crash every page:
  // treat the visitor as signed out so they land on the login page.
  let signedIn = false;
  try {
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  } catch (err) {
    console.error("[proxy] Could not verify the Supabase session:", err);
  }
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!signedIn && !isPublic) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = path && path !== "/" ? `?next=${encodeURIComponent(path)}` : "";
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  // Skip static assets and API routes (the ingest API uses its own API-key auth;
  // the export API checks the session itself).
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
