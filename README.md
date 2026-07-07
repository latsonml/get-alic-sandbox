# Alic — app.getalic.com

Cash flow management for small businesses: live cash forecasting, A/R chase
sequences, scenario modeling, shortfall alerts with financing options, and MCA
reconciliation. The full product specification lives in [CLAUDE.md](./CLAUDE.md).

## Stack

Next.js (App Router) · TypeScript · Tailwind v4 · TanStack Query · Zustand ·
Framer Motion · Recharts · Supabase (Postgres/Auth/RLS/Storage/Edge
Functions/Realtime) · Stripe · Plaid · QuickBooks Online · Heron Data · Resend ·
Anthropic Claude.

## Getting started

```bash
cp .env.example .env.local   # fill in keys
npm install
npm run dev                  # http://localhost:3000
```

Database (Supabase CLI must be linked to the project):

```bash
supabase db push             # applies supabase/migrations/
```

Tests and type checks:

```bash
npm test                     # Vitest — entitlements, money math
npm run lint                 # tsc --noEmit
```

## Deploy (DigitalOcean App Platform)

This project is a **Next.js Web Service** (SSR + API routes + auth middleware). It
cannot run as a DigitalOcean **Static Site** (`output: 'export'`) without removing
server features. Use App Platform → **Web Service** so routes like `/login`,
`/login/forgot-password`, `/dashboard`, and `/settings/organization` resolve on
direct navigation (no 404).

1. Push to [github.com/latsonml/get-alic-sandbox](https://github.com/latsonml/get-alic-sandbox)
2. DigitalOcean → **Create App** → GitHub → select `get-alic-sandbox` → **Web Service**
3. Build: `npm ci && npm run build` · Run: `npm start` · HTTP port: `8080`
4. Or import [`.do/app.yaml`](./.do/app.yaml) with `doctl apps create --spec .do/app.yaml`
5. Add environment variables from [`.env.example`](./.env.example); set
   `NEXT_PUBLIC_APP_URL` to your App Platform URL (e.g. `https://get-alic-sandbox-xxxxx.ondigitalocean.app`)
6. In Supabase Auth → URL Configuration, add your App Platform origin to **Redirect URLs**
   (`https://<your-app>/auth/callback`)

## Architecture notes

- **Entitlements** — `supabase/functions/_shared/entitlements.ts` is the single
  source of truth mapping subscription state → feature flags and limits. Next.js
  re-exports it from `src/lib/entitlements`; Edge Functions import it directly.
  Server access goes through `getEntitlements(orgId)`
  (`src/lib/entitlements/server.ts`), which resolves from the `subscriptions`
  table and persists to the `entitlements` table. UI reads `useEntitlements()`.
- **Auth** — Supabase SSR. `src/proxy.ts` (Next 16's middleware) refreshes the
  session and guards all non-public routes. New users create their org via the
  `create_organization` RPC (owner membership + default settings, atomic).
- **RLS** — every org-scoped table is policy-guarded via
  `private.is_org_member()` / `private.is_org_admin()`. Provider tokens live in
  `integration_credentials`, which has RLS enabled and **no** client policies:
  only the service role can touch it, and payloads are AES-256-GCM encrypted at
  the app layer (`CREDENTIALS_ENCRYPTION_KEY`).
- **Money** — integer cents everywhere (`bigint` + `currency`), USD for v1.
  Timestamps are UTC `timestamptz`; per-org `timezone` drives scheduling logic.

## Provider environment progression

Everything is built against sandbox/test modes. Flipping any single provider to
production is an independent, env-driven switch — no code changes.

| Provider   | Current env      | Production gate                              | Status      |
| ---------- | ---------------- | -------------------------------------------- | ----------- |
| Plaid      | `PLAID_ENV=sandbox` | Plaid production access request (dashboard) | Not started · webhook `/functions/v1/plaid-webhook` |
| QuickBooks | `QBO_ENV=sandbox` | Intuit app review                            | Not started · redirect `/functions/v1/qbo-callback` |
| Stripe     | test mode        | Stripe account activation                    | **Payment Links + webhook live (test)** · `/functions/v1/stripe-webhook`, 6 events, signature-verified |
| Heron      | live key         | n/a (usage-billed)                           | Webhook `/functions/v1/heron-webhook` |
| Resend     | live key         | Domain verification (SPF/DKIM) per org       | Shared domain fallback |
| Supabase   | single project   | Split staging / production projects          | Single project (dev) |

Billing flow today: `/upgrade` → Stripe Payment Link (with `client_reference_id=<orgId>`)
→ `stripe-webhook` Edge Function → `subscriptions` + recomputed `entitlements`.
Configure each Payment Link's **After payment** redirect to
`/dashboard?checkout=success` so users return to the onboarding overlay, which
auto-advances once the webhook updates `entitlements`.
Verification scripts: `scripts/verify-phase1.mjs`, `scripts/verify-stripe-webhook.mjs`,
`scripts/verify-phase2-ui.mjs` (dev server required), `scripts/seed-smoke-test.mjs`.

## Status — all 10 phases complete

Foundation (schema/RLS/auth/entitlements) → app shell + demo mode → onboarding
wizard with scored plan recommendation → Plaid + Heron pipeline (sandbox-
verified, Realtime UI) → forecast engine → QuickBooks + chase sequences (real
sends verified) → scenario modeling → alerts + financing + pg_cron scheduled
jobs → the flagship MCA reconciliation module (upload → extraction →
review → debit matching → reconciliation → clause-gated refund requests) →
polish (CSV exports, team management, system-health view, loading/error
states).

**Deployed Edge Functions:** `stripe-webhook`, `plaid-webhook`,
`heron-webhook`, `qbo-callback`, `chase-sender`, `resend-inbound`,
`daily-jobs`. Scheduled via pg_cron: integration refresh every 4h, forecast +
alerts daily 06:00 UTC, chase sender every 30 min (secret-authed via
`private.job_config`; populate with `scripts/setup-job-config.mjs`).

**Env-gated (activate by adding the key):** Stripe Checkout/Portal
(`STRIPE_SECRET_KEY` — Payment Links are the working checkout meanwhile) and
all LLM features (`ANTHROPIC_API_KEY` — contract extraction, email drafting,
plain-English scenarios; every flow has a manual fallback).

**Verification:** `npm test` (110 unit tests — entitlements, forecast +
reconciliation money math, scenarios, alerts, chase, crypto) plus live
end-to-end scripts in `scripts/`: `verify-phase1.mjs` (RLS),
`verify-stripe-webhook.mjs` (billing lifecycle), `verify-phase2-ui.mjs` (SSR),
`verify-phase4-plaid.mjs` (Plaid sandbox → deployed webhook),
`verify-phase6-chase.mjs` (real chase emails), `verify-phase9-mca.mjs`
(reconciliation + refund request). `scripts/cleanup-test-data.mjs` clears
test residue.
