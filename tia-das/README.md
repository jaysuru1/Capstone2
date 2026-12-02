# TIA-DAS — Daet Tourism Impact Assessment and Data Analytics System

**Subsystem 10 of CONNECT-DAET.ph** · Municipal Tourism, Culture and Arts Office (MTCAO), Daet, Camarines Norte

TIA-DAS collects, verifies, analyzes and reports the **economic, social, environmental and governance impacts of tourism** in Daet. It combines a secured administrator dashboard, data-management modules, statistical analytics, short-term forecasting, Gemini-powered AI analysis, printable/CSV reports, an immutable audit log, and an ingestion API for the other CONNECT-DAET subsystems.

> **Demonstration data.** The optional seed file creates *synthetic* records (flagged `is_demo = true`). Every screen, report and CSV export labels them. They are **not** official statistics of the Municipality of Daet. Archive them in **Settings › Demonstration data** before official use.

---

## 1. Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Recharts, lucide-react |
| Backend | Next.js Server Components, Server Actions and Route Handlers |
| Database | Supabase PostgreSQL with Row Level Security (RLS), triggers and SQL analytics functions |
| Authentication | Supabase Auth (email + password, cookie sessions via `@supabase/ssr`) |
| AI | Google Gemini API (`@google/genai`) with a strict JSON response schema |
| Validation | Zod (API) + shared form validation + database constraints |
| Hosting | Vercel |

## 2. Architecture

```
 Browser (admin)                       CONNECT-DAET subsystems (1–9, 11)
      │  HTTPS, session cookie                  │  HTTPS, Bearer API key
      ▼                                          ▼
 ┌──────────────────────── Next.js on Vercel ─────────────────────────┐
 │ proxy.ts ── refreshes session, redirects signed-out users           │
 │ (app)/*  ── Server Components: pages read data with the USER's     │
 │             session → every query is filtered by RLS               │
 │ Server Actions ── create/edit/archive/verify, reports, AI, admins  │
 │ /api/analytics/ingest ── API-key auth → validate → dedupe → log →  │
 │                          insert PENDING records (service key)      │
 │ /api/reports/export   ── CSV export (user session, RLS)             │
 │ lib/analytics ── KPIs, composite indices, rule-based insights,      │
 │                  forecasting (pure TypeScript)                      │
 │ lib/ai ── builds AGGREGATED payload → Gemini → validated JSON       │
 └──────────────┬───────────────────────────────────────┬────────────┘
                │                                       │ aggregated stats only
                ▼                                       ▼
   Supabase (PostgreSQL + Auth)                  Google Gemini API
   • RLS on every table  • role helper functions
   • integrity triggers (no future dates, review workflow, archive-only)
   • audit triggers + immutable audit_logs
   • SQL aggregation functions (fn_*_series, fn_destination_summary …)
```

Security is enforced **in the database**, not only in the UI: even a hand-crafted API call with a valid session cannot read data without an active admin profile, cannot verify records without the admin role, cannot delete records, and cannot alter the audit log.

## 3. Project structure — where each file belongs

```
tia-das/
├─ .env.example                  Environment variable template (copy to .env.local)
├─ next.config.ts                Security headers, build config
├─ supabase/
│  ├─ migrations/
│  │  ├─ 20261202000001_schema.sql     Tables, constraints, indexes
│  │  ├─ 20261202000002_security.sql   Role helpers, triggers, audit log, RLS policies
│  │  └─ 20261202000003_analytics.sql  Aggregation functions, data sources, destinations
│  ├─ seed_demo.sql              OPTIONAL synthetic demonstration data (is_demo = true)
│  └─ tests/db.test.mjs          40 database checks (RLS, roles, triggers, audit, analytics)
├─ tests/logic.test.ts           30 checks (forecasting, periods, ingest validation, CSV)
└─ src/
   ├─ proxy.ts                   Session refresh + login redirect (Next 16 "proxy", formerly middleware)
   ├─ app/
   │  ├─ layout.tsx, globals.css Root layout, theme colours, print styles
   │  ├─ login/                  Login page, login/logout server actions
   │  ├─ (app)/                  Protected area (layout checks active admin)
   │  │  ├─ dashboard/           KPI cards, 8 charts, insights
   │  │  ├─ data/[module]/       Generic list / new / edit pages for:
   │  │  │                       arrivals, economic, social, environmental,
   │  │  │                       governance-indicators, destinations
   │  │  ├─ data/actions.ts      Create, update, archive, restore, verify/reject
   │  │  ├─ governance/          Verification queue, compliance, sources, activity
   │  │  ├─ ai-analytics/        Gemini analysis (generate, history, input transparency)
   │  │  ├─ forecasting/         Monthly projections, save forecast
   │  │  ├─ reports/             Report builder, printable layout, report history
   │  │  ├─ data-sources/        Sources, API keys (generate/rotate/revoke), API docs
   │  │  ├─ import-logs/         Ingestion log viewer
   │  │  ├─ admins/              Administrator accounts and roles (super admin)
   │  │  ├─ audit-logs/          Immutable audit log viewer
   │  │  └─ settings/            Profile, password, destinations link, demo data
   │  └─ api/
   │     ├─ analytics/ingest/route.ts   CONNECT-DAET ingestion endpoint
   │     └─ reports/export/route.ts     CSV export
   ├─ components/                UI kit, sidebar shell, charts, KPI cards, forms
   └─ lib/
      ├─ supabase/               server (user session) and admin (service key) clients
      ├─ auth.ts, roles.ts       Current admin, role guards
      ├─ modules/                Field definitions + server-side validation per module
      ├─ analytics/              queries (RPC), metrics, insights, forecast, chart data
      ├─ ai/                     AI input builder (aggregated only) + Gemini client
      ├─ ingest.ts               API keys + strict event schemas
      ├─ audit.ts, csv.ts, period.ts, format.ts, validation.ts, env.ts
```

## 4. Database design (summary)

| Table | Purpose |
|---|---|
| `admin_roles` | super_admin, admin, encoder, viewer and their capabilities |
| `admin_profiles` | One row per Supabase auth user: name, position, role, status (pending/active/inactive) |
| `destinations` | Daet destinations, code (slug), category, assessed daily carrying capacity |
| `data_sources` | MTCAO manual encoding + CONNECT-DAET subsystems; SHA-256 hash of API key |
| `tourist_arrivals` | Aggregated local/foreign counts per destination and date |
| `economic_records` | Spending, revenue, jobs, establishments per period; `data_basis` = documented / estimated |
| `social_records` | Satisfaction (with respondents), feedback summary, community & cultural activity |
| `environmental_records` | Water, electricity, waste, recycling, compliance, water quality, cleanliness |
| `governance_indicators` | Target vs actual compliance indicators per period |
| `analytics_summaries` | Snapshot of metrics for each generated report |
| `ai_insights` | AI output **and** the exact aggregated input that was sent |
| `forecasts` | Saved projections with method and back-test accuracy |
| `import_logs` | Every ingestion attempt; unique (source, event_id) for duplicate protection |
| `audit_logs` | Append-only log; UPDATE/DELETE/TRUNCATE blocked by triggers and privileges |

All record tables share: `verification_status` (pending → verified/rejected), `verified_by/at`, `is_demo`, `created_by/updated_by`, and soft-delete columns `archived_at/by/archive_reason`. Records are **never hard-deleted**.

Database rules worth knowing:
- Reporting dates in the future are rejected (Asia/Manila calendar).
- New records are always **pending** unless created by an administrator; editing a verified record returns it to pending.
- Only `super_admin`/`admin` can verify or reject; archived records are read-only until restored.
- Only a super administrator can change roles/status, and nobody can change their own.
- New sign-ups get a *pending viewer* profile with **no access** until activated.
- No tourist names, contact details or other personal identifiers are stored anywhere.

## 5. Setup

### 5.1 Prerequisites
- Node.js 20.9+ (tested on Node 24) and npm
- A Supabase project (free tier is enough) — <https://supabase.com>
- A Gemini API key — <https://aistudio.google.com/apikey> (optional; everything except AI analysis works without it)

### 5.2 Create the database
1. In the Supabase dashboard open **SQL Editor**.
2. Run the three files in `supabase/migrations/` **in order** (001 → 002 → 003).
   *(Or with the Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`.)*
3. *(Optional)* Run `supabase/seed_demo.sql` to load clearly-labelled demonstration data (about two years of synthetic records).
4. **Authentication › Sign In / Providers:** keep Email enabled and **turn off "Allow new users to sign up"** (accounts are created by the super administrator).

### 5.3 Create the first super administrator
1. **Authentication › Users › Add user › Create new user** — enter the email and a strong password, tick *Auto Confirm User*.
2. In **SQL Editor** run (replace the email):
   ```sql
   update public.admin_profiles
      set role_code = 'super_admin', status = 'active', full_name = 'Your Name'
    where email = 'tourism.admin@example.gov.ph';
   ```
Further accounts are created from **Administrator Management** inside the app.

### 5.4 Configure and run locally
```powershell
cd tia-das
copy .env.example .env.local   # then fill in the values
npm install
npm run dev                     # http://localhost:3000
```

| Variable | Where to find it | Exposure |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings › API | public |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings › API Keys (publishable / anon) | public |
| `SUPABASE_SECRET_KEY` | Project Settings › API Keys (secret / service_role) | **server only** — used by the ingest API and admin-account creation |
| `GEMINI_API_KEY` | Google AI Studio | **server only** |
| `GEMINI_MODEL` | optional, default `gemini-3.8-flash` | server only |

### 5.5 Deploy to Vercel
1. Push the `tia-das` folder to a Git repository and import it in Vercel (framework: Next.js).
2. Add the environment variables above (Production + Preview).
3. Deploy. In Supabase **Authentication › URL Configuration** set the Site URL to your Vercel domain.

### 5.6 Tests and quality checks
```powershell
npm test            # 30 logic checks + 40 database checks (embedded Postgres, no Supabase needed)
npm run typecheck
npm run lint
npm run build
```

## 6. Using the system

| Module | What it does |
|---|---|
| **Dashboard** | 8 KPIs (total/local/foreign arrivals, revenue, employment, satisfaction, sustainability, overall performance) with change vs. previous period; trend charts; destination breakdown; impact comparison; key insights. Filters: daily, weekly, monthly, quarterly, annually, custom range. |
| **Tourist Arrivals / Economic / Social / Environmental** | Add, edit, search, filter, archive/restore, verify/reject. Validation rejects negatives, missing required fields, future dates, recycled > waste, rating without respondents, and personal identifiers in text. |
| **Governance** | Verification queue across all record types, verification and compliance rates, data sources, import results, recent administrative activity, governance indicators. |
| **AI Analytics** | Generates an impact analysis, insights (with evidence), recommendations (with rationale) and a performance summary from aggregated data; shows exactly what was sent to the AI; keeps history. Rule-based insights are always shown alongside. |
| **Forecasting** | 3/6/12-month projections for arrivals, revenue, spending or waste. Requires ≥ 6 complete months; uses seasonality when ≥ 24 months. Projected values are labelled and shown with a ≈95% interval and back-test error. |
| **Reports** | Overall, arrivals, economic, social, environmental, governance and AI reports for any date range; summary tables, charts, findings; **CSV export** and **Print / Save as PDF**. Each generation is logged and its metrics snapshot saved. |
| **Data Sources / Import Logs** | Register sources, generate/rotate/revoke API keys (shown once, stored as a hash), view every ingestion attempt. |
| **Administrator Management** | Create accounts, assign roles, activate/deactivate, reset passwords, view each admin's activity. |
| **Audit Logs** | Filterable, read-only history of logins, data changes, verifications, reports, AI runs, imports and admin changes. |

### Composite indices (0–100)
- **Economic:** 50 + ½ × % change in tourism revenue vs. previous equal-length period (50 = no change).
- **Social:** respondent-weighted satisfaction rescaled from 1–5.
- **Environmental:** average of waste diversion (50 % = full marks), cleanliness, collection compliance, and share of good water-quality results.
- **Governance:** average of record verification rate and indicator compliance.
- **Overall:** average of the available indices — missing dimensions are excluded, never assumed.

## 7. CONNECT-DAET ingestion API

`POST /api/analytics/ingest` · `Authorization: Bearer <API key>` · `Content-Type: application/json`

Body: a single event or `{ "events": [ … ] }` (max 100 events, 256 KB).

```json
{
  "event_id": "rewards-2026-11-30-bagasbas",
  "event_type": "tourist_arrivals",
  "occurred_at": "2026-11-30T18:00:00+08:00",
  "data": { "report_date": "2026-11-30", "destination": "bagasbas-beach", "local_count": 120, "foreign_count": 8 }
}
```

| `event_type` | `data` fields (unknown fields are rejected) | Stored in |
|---|---|---|
| `tourist_arrivals` | `report_date`*, `destination`* (slug), `local_count`*, `foreign_count`*, `notes` | tourist_arrivals |
| `economic_activity` | `period_start`*, `period_end`*, `destination`, `visitor_spending`, `tourism_revenue`, `jobs_direct`, `jobs_indirect`, `active_establishments`, `new_establishments`, `data_basis` (documented/estimated, default estimated), `notes` | economic_records |
| `visitor_feedback` | `report_date`*, `destination`, `satisfaction_rating` (1–5, needs `respondents`), `respondents`, `feedback_summary` | social_records |
| `community_activity` | `report_date`*, `destination`, `community_participants`, `community_events`, `cultural_activities`, `observation` | social_records |
| `environmental_reading` | `report_date`*, `destination`, `waste_kg`, `waste_recycled_kg`, `waste_collection_compliance`, `water_m3`, `electricity_kwh`, `water_quality` (good/fair/poor), `cleanliness_score` (1–5), `observation` | environmental_records |

Response: `{ source, summary, results: [{ event_id, status, record_id?, message? }] }` with HTTP **200** (all accepted or duplicate), **207** (mixed), **422** (all rejected), **401** (bad key), **403** (inactive source), **400/413** (bad body).

Guarantees: API-key authentication per source · strict validation · source identification · duplicate protection on `(source, event_id)` · every attempt logged in `import_logs` · records stored as **pending** for verification · personal identifiers rejected.

TIA-DAS does **not** replace the other subsystems; it only receives their aggregated tourism activity for impact monitoring.

## 8. Security and privacy

- Supabase Auth sessions in HTTP-only cookies, refreshed by `proxy.ts`; every protected page and action re-checks the active admin profile.
- RLS on all tables; role checks in SQL (`is_active_admin`, `can_write_records`, `can_verify_records`, `is_super_admin`).
- Secret keys are server-only; the browser never receives the service key or Gemini key.
- Passwords: ≥ 12 characters with upper/lower case, number and symbol; generic login errors (no account enumeration).
- Only aggregated, non-identifiable statistics are sent to Gemini; the exact payload is saved with each analysis.
- CSV exports neutralize spreadsheet formula injection; security headers (no framing, no sniffing).
- Audit log is append-only at the database level.

## 9. ISO/IEC 25010 quality characteristics

| Characteristic | How TIA-DAS addresses it |
|---|---|
| Functional suitability | All modules write to and read from the database; validation in UI, server and DB |
| Performance efficiency | Aggregation in SQL functions with indexes; parallel queries; paginated lists |
| Compatibility | REST ingestion API with JSON for CONNECT-DAET subsystems; CSV export |
| Usability | Consistent layout, collapsible sidebar, responsive design, clear labels, empty states, keyboard focus |
| Reliability | Transactions per record, duplicate protection, error pages, graceful AI failure handling |
| Security | RLS, role-based access, API keys (hashed), immutable audit log, secret isolation |
| Maintainability | Modular folders, config-driven data modules, pure analytics functions with tests |
| Portability | Standard Next.js + PostgreSQL; runs locally or on Vercel + any Supabase project |

## 10. Limitations and notes
- Forecasts are statistical projections from recorded data only; they do not model external shocks (typhoons, policy changes).
- Composite indices are transparent decision-support indicators, not official ratings.
- The ingestion endpoint has no built-in rate limiting; use Vercel Firewall rules if needed.
- Destination barangays and capacities should be confirmed by the MTCAO.
