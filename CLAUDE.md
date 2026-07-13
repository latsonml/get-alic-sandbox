<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices. (Note: `middleware.ts` is now `src/proxy.ts` in Next 16.)
<!-- END:nextjs-agent-rules -->

# Alic — Project Brief (persistent specification)

Alic is a production-grade SaaS cash flow management platform for small businesses, built at app.getalic.com (marketing site: getalic.com). This document is the persistent project specification. Treat it as the source of truth for every phase.

## Repo conventions (established in Phase 1)

- **Secrets:** all keys live in `.env.local` (gitignored); `.env.example` is the template. Never hardcode or expose keys client-side.
- **Entitlements:** the canonical resolver is `supabase/functions/_shared/entitlements.ts` — pure TS, zero imports, shared verbatim by Next.js (via `src/lib/entitlements`) and Edge Functions. **No plan names or limits anywhere else.** Plan pricing/display metadata: `supabase/functions/_shared/plans.ts`.
- **Database:** migrations in `supabase/migrations/`, applied with `supabase db push` (CLI is linked to the project). Provider tokens go in `integration_credentials` (service-role only, AES-256-GCM encrypted at app layer with `CREDENTIALS_ENCRYPTION_KEY`). All money = integer cents (`bigint`) + `currency` char(3), USD v1. All timestamps `timestamptz` UTC; org-local logic uses `organizations.timezone`.
- **Auth:** Supabase SSR (`@supabase/ssr`); session refresh + route protection in `src/proxy.ts`; org creation via the `create_organization` RPC.
- **Tests:** `npm test` (Vitest, `tests/`). Money math (forecast + reconciliation engines) and entitlements must stay under test.
- **Design tokens:** `src/app/globals.css` (@theme). Fonts: Cambo (display), Inter (body — substitute for Aspekta), Geist Mono. `.money` class for tabular figures.
- **Billing (Phase 2 interim):** plans are sold via Stripe Payment Links (`NEXT_PUBLIC_STRIPE_LINK_*`), always built through `src/lib/billing/payment-links.ts`, which appends `client_reference_id=<orgId>` — that's how the webhook maps Stripe customers to orgs. The deployed `stripe-webhook` Edge Function (signature-verified, idempotent via `stripe_webhook_events`, out-of-order replay) keeps `subscriptions` + `entitlements` current. Full Stripe Checkout + Customer Portal replace the links in Phase 3.
- **Demo data:** `private.seed_demo_data(org)` runs inside `create_organization`; `private.clear_demo_data(org)` clears it when real integrations connect. Demo reconciliation figures are computed from the seeded Heron summaries + funder debits — never hardcoded.
- **App shell:** `getOrgContext()` (`src/lib/data/context.ts`) is the per-request org/entitlements lookup for all `(app)` pages. UI state (sidebar) in Zustand (`src/lib/stores/ui.ts`); server state via server components/TanStack Query only.

## Product Summary

Alic helps small businesses (1) get paid faster via automated A/R chase sequences, (2) see and forecast their cash position from live bank data, (3) stress-test decisions with scenario modeling, (4) get ahead of shortfalls with proactive financing offers, and (5) — its unique differentiator — automatically reconcile Merchant Cash Advance (MCA) positions and recover overpayments from funders.

Benchmark each module against the best-in-class competitor for that job:
- **A/R chase sequences:** Chaser, Upflow, Invoiced — polite escalating reminder sequences, per-customer timelines, reply detection.
- **Cash forecasting & visibility:** Float, Pulse, Centime, Fathom — daily-granularity forecast charts, actual vs. projected, minimum-buffer lines.
- **Scenario modeling:** Causal, Float scenarios — instant toggle-on/toggle-off what-ifs layered over the baseline.
- **MCA reconciliation:** no direct competitor exists — designed from first principles as the flagship differentiator, with the rigor of a bank reconciliation tool.

## Brand

Primary teal `#29F197`, clean modern fintech aesthetic, generous whitespace, card-based dashboard modules, live-data badges ("Live · synced 2 min ago"), confident plain-spoken microcopy ("Know your runway, always").

Palette: Black `#161515` · Secondary Text `#555151` · Stroke `#EEEAEA` · Off White `#F8F7F7` · White `#FFFFFF` · Pink (sparingly) `#DF8BE0` · Turquoise `#A4F7D2`. Accents: amber for warnings, rose for danger/below-buffer.

Landing style guide: Cambo (Bold 76px/-4px H1; Regular 64px H2, 54px H3), Aspekta 450/500 for H4/H5 and body tiers (24/20/18/16px), Geist Mono for buttons. Aspekta is not on Google Fonts — Inter is the substitute until font files are added.

## Tech Stack

- **Frontend:** Next.js (App Router, currently v16 — see agent rules above), TypeScript, Tailwind CSS v4, shadcn/ui-style components, Recharts. **TanStack Query** for all server state (caching, invalidation on mutations, optimistic updates); **Zustand** for client/UI state only (scenario toggles, filters, wizard progress, sidebar) — server state stays out of Zustand. **Framer Motion** micro-animations. Server components by default.
- **Backend:** Supabase (Postgres, Auth, RLS, Storage for contracts, Edge Functions for webhooks/scheduled jobs, pg_cron or scheduled functions, Realtime for live UI push).
- **Integrations:** QuickBooks Online, Plaid, Heron Data, Resend, Stripe (Billing + webhooks), Anthropic Claude (contract extraction, email drafting, scenario parsing). Gmail sending deliberately out of scope for v1.
- All secrets in env vars; all third-party calls in Edge Functions or server routes.

## Core Data Model

Normalized Postgres with RLS scoped to `organization_id`; multi-user orgs with roles (owner, admin, member). Implemented in `supabase/migrations/20260706000001_init.sql`: organizations, profiles, organization_members, integrations (+ integration_credentials, service-role only), bank_accounts, bank_transactions (Heron enrichment columns), heron_summaries, invoices, bills, chase_sequences/chase_steps/chase_enrollments/chase_emails, forecasts/forecast_lines (+ manual_forecast_items), scenarios/scenario_items, alert_settings/alerts, financing_offers, mca_positions/mca_payments, reconciliations/reconciliation_emails, subscriptions, entitlements, onboarding_state, notifications, audit_log, job_runs, external_api_logs. Storage bucket `contracts` (path: `<org_id>/…`, org-scoped policies). Realtime publication on bank_transactions, bank_accounts, invoices, integrations, notifications, entitlements. Demo rows carry `is_demo = true`.

## Feature 1 — A/R Chase Sequences (QuickBooks + Resend)

- QBO OAuth; sync open invoices (A/R) and bills (A/P) on connect + scheduled refresh (every few hours) + manual "Sync now"; QBO webhooks where available.
- Prebuilt templates (Friendly: −3 days, due date, +7, +14, +30 escalating) + sequence builder (steps, delays, copy) with merge variables `{customer_name} {invoice_number} {amount_due} {due_date} {payment_link}`.
- LLM "draft this email for me" with tone options (friendly / firm / final notice).
- **{payment_link} must work:** QB Payments invoice link when enabled; else generate a Stripe Payment Link (payment recorded back against the invoice on webhook). Every chase email has a working "Pay now" path.
- Sending via Resend with `reply-to` = the user's own email. Track sends; auto-pause enrollment on invoice paid or reply detected (Resend inbound / monitored reply address), plus manual "mark as replied / pause" fallback.
- **A/P push sequences:** schedule/plan bill payments; vendor notices ("payment scheduled for X") to strategically time outflows.
- Per-customer timeline: every invoice, email, reply, payment in one thread.

## Feature 2 — Cash Flow Forecasting (Plaid + Heron)

- Plaid Link (checking, savings, credit); transactions + balances; refresh via `TRANSACTIONS: SYNC_UPDATES_AVAILABLE` webhooks.
- **Real-time UI:** webhook → Edge Function → upsert → Supabase Realtime. New transactions animate in with a "3 new transactions" toast; sync chips go "Syncing…" → "Live · synced just now"; TanStack Query invalidates on Realtime events.
- Heron enrichment per transaction (category, merchant, recurring) + monthly summaries into `heron_summaries`.
- Forecast engine (server-side, deterministic, explainable): current live balances → layer open invoices (due date adjusted by customer's historical avg days-late), open bills, Heron recurring items (rent, payroll, subscriptions, loan/MCA debits), manual items → daily projected balance for 30/90/180-day horizons.
- Forecast page: current balance, lowest projected balance + date, days-to-shortfall, actual vs. forecast area chart with dashed minimum-buffer line and shaded below-buffer region.

## Feature 3 — Scenario Modeling

- Toggleable what-if items over the baseline: delayed receivable (shift an actual open invoice), new/removed recurring expense, one-time expense/income, new hires, financing draw with repayment schedule, cost cuts.
- Instant recompute: baseline vs. with-scenarios lines; cards show new lowest balance, delta vs. baseline, days the shortfall moved.
- LLM "describe your scenario in plain English" → structured items, user confirms before applying.

## Feature 4 — Shortfall Alerts & Financing Offers

- Settings: minimum balance ($), minimum days-of-runway, channels (Resend email, in-app), advance warning window.
- Daily scheduled forecast re-run; if projected balance crosses the threshold within the horizon, fire: "Your balance is projected to fall below $25,000 on Aug 14 — 42 days from now."
- Financing module on shortfall with lead time: options ranked cheapest/healthiest → most expensive: collect outstanding A/R faster (→ chase sequences), line of credit, SBA loan, term loan, invoice factoring — explicitly positioned as alternatives to high-interest MCAs (core brand messaging). Show estimated time-to-fund vs. days until shortfall. Partner-ready offer cards (CTAs, tracked clicks), placeholder partners initially.

## Feature 5 — MCA Reconciliation (Flagship)

- Contract upload (PDF/image) → Storage → Edge Function → Claude extraction with per-field confidence: funded amount, factor rate, payback amount, specified percentage, funded date, reconciliation/support email, payment amount + frequency (daily/weekly), funder name.
- Review screen: user confirms/corrects each field; low-confidence fields flagged visually.
- **Payment detection:** match bank debits to funder via Heron merchant enrichment + expected amount/frequency; user confirm or manual tagging.
- **Clause detection:** detect reconciliation/true-up provision; capture exact quoted text, section, stated procedure/deadline. If absent: flag "No reconciliation right detected — review contract" and do NOT send refund requests.
- **Heron is authoritative for revenue** (funders themselves underwrite on Heron — hard to dispute). Monthly revenue from heron_summaries, prorated for partial first/last months from funded date; methodology cited in the email; Heron figures shown to the user for full transparency.
- **Engine** (monthly per position + on-demand custom periods): revenue → `calculated_amount = revenue × specified_percentage` → `actual_paid = Σ confirmed funder debits` → overpaid variance = actual_paid − calculated_amount.
- **Refund request email** via LLM from org's Resend, to the contract's reconciliation email: position details, period, revenue, calculated owed, actual paid, variance, formal refund/credit request per the reconciliation provision. Preview + approve before send (optional auto-send). Log to reconciliation_emails; track sent / funder responded / refunded / disputed; follow-up reminders.
- Positions dashboard: payoff progress, prominent effective-APR equivalent (educational), next expected debit, cumulative recoveries ("$3,240 recovered").
- Gating: Pro = 2 positions, Premium = unlimited.

## Feature 6 — Billing (Stripe)

- **Free $0**: live cash flow forecasting + outstanding/overdue receivables (QuickBooks). Live integrations (Plaid, QuickBooks, Heron) connect for free — no card required. A/R chase and everything below are the paid unlocks. This is the default plan (no subscription row); resolves to `FREE_ENTITLEMENTS`.
- **Starter $49/mo** ($490/yr): + A/R chase + A/P push, financing module.
- **Pro $149/mo** ($1,490/yr): + MCA reconciliation (2 positions) + scenario modeling.
- **Premium $249/mo** ($2,490/yr): + unlimited MCA positions.
- **No free trial for paid tiers.** Annual = 2 months free, monthly/annual toggle. "Turn on chasing" and other locked features route to `/upgrade`. Sample-vs-live data is a separate axis from billing — governed by `organizations.demo_mode` (Demo Mode), not the plan.
- Stripe Checkout; Customer Portal for upgrades/downgrades/payment methods/cancel.
- Webhook Edge Function: `checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.payment_failed`, `invoice.paid` — `subscriptions` table is the source of truth.
- **Centralized entitlements:** one module maps subscription state → `{ flags + limits }`. Every access decision resolves through it; recompute + persist on every Stripe webhook; `getEntitlements(orgId)` + client hook. Limits show upgrade prompts, never hard errors. Dunning: banner + 14-day grace → read-only with integrations paused.

## Feature 7 — Onboarding

Two-step wizard, progress in `onboarding_state`, resumable (the MCA questionnaire and plan-selection/pre-payment steps were removed — signup lands on the free tier):
1. You & your company (name, company, industry).
2. Connect accounts — Plaid (live forecast) + QuickBooks (receivables), or "skip for now — explore with sample data". No payment required; connecting is free. Persists on the dashboard as the "Finish setting up" card. Demo data clears (one confirmation) as real data connects.

Upgrading to a paid tier happens later, in-app: the invoices/collections "Turn on chasing" CTA and locked feature pages route to `/upgrade` (Stripe Payment Links).
6. If user has MCAs: prompt contract upload immediately — fastest path to the "aha" (extraction + first reconciliation preview).

## Dashboard & Design Requirements

- **Layout:** left sidebar (Dashboard, Forecast, Accounts, Invoices/Collections, Bills, Scenarios, Advances, Financing, Alerts, Settings), org switcher, user menu, top bar with global sync status + notification bell.
- **Home:** (1) hero cash position card (total, live badge, sparkline), (2) forecast summary (lowest projected, days to shortfall, mini chart with buffer), (3) A/R snapshot (outstanding, overdue, top 3 overdue customers + quick chase), (4) MCA snapshot (positions, next debit, recoveries), (5) active alerts, (6) activity feed. Cards deep-link.
- **Visual language:** restrained neutral palette on near-white, one warning accent (amber), one danger (rose). Inter-class typeface, tabular figures for all money, 8px grid, rounded-xl cards, subtle borders over shadows. Smooth gradient area charts, dashed buffer lines, shaded breach regions — matching the marketing mocks.
- **Micro-animations:** money count-up (~400ms ease-out), chart draw-in + smooth morph on scenario toggle, card hover lift + stagger-fade page load, Realtime row slide-in, skeleton shimmer, animated progress rings, success check-draw moments, shared-layout sidebar/tab transitions, springy toasts. 150–400ms, spring/ease-out, respect `prefers-reduced-motion`, never block interaction.
- **States:** real empty states with CTAs, loading skeletons, error states everywhere. No dead ends.
- **Responsive:** fully usable on mobile; cards stack, tables become card lists.

## Cross-Cutting

- **Notifications:** in-app + Resend email for threshold breaches, reconciliation results, refund follow-ups due, chase replies, failed syncs, failed payments.
- **Settings:** org profile, team & roles, integration management (connect/disconnect/reauth), alert thresholds, email preferences (sender name, reply-to), chase defaults, billing.
- **Security:** RLS everywhere; tokens encrypted at rest; webhook signature verification (Stripe, Plaid, QBO, Heron); rate-limit public endpoints; audit log for sensitive actions.
- **Reliability:** idempotent syncs with cursor/sync-token storage; retries with backoff; per-integration "last synced" in UI; dead-letter logging (`job_runs`).
- **Compliance:** financing info is educational, not financial advice; data deletion on account close; Plaid/QBO data used only for the user's own analysis.

## Email Architecture

Resend only for v1 (account exists); no Gmail OAuth/sending — but sending goes behind a provider interface so Gmail can be added later. Reply-to = user's own email on every message. Per-org verified-domain sender where possible (DNS/SPF/DKIM walkthrough in settings), falling back to `@mail.getalic.com` with org display name. Reply detection: Resend inbound / monitored address + manual "mark as replied". Business correspondence, not marketing: no unsubscribe footer; include org's business name and address in the footer.

## Email Template Library

Ship with real default copy (editable per org), every email rendered with one-click copy-to-clipboard (animated check): chase steps 1–5 (−3 days friendly → due date → +7 firmer → +14 second notice → +30 final notice), A/P vendor payment-scheduled notice, and the flagship MCA reconciliation refund request citing `{clause_reference}` (quoted true-up clause + section from extraction), period revenue (Heron-derived), calculated amount, actual debited, and the overpayment variance. The LLM "draft for me" personalizes these templates rather than writing from scratch. Canonical template copy ships in code with the chase (Phase 6) and reconciliation (Phase 9) phases.

## Environments & API Progression

Build entirely against sandbox/test modes (Plaid Sandbox, QBO sandbox, Stripe test, Heron sandbox if available) with env-driven per-provider switches. Each provider's production approval is an explicit gate (Plaid production request, Intuit app review, Stripe activation) — documented in README with status; any provider can go live independently. Separate staging/production Supabase projects; Vercel-style hosting with preview deploys.

## Conventions

- Money: integer cents, USD v1, currency column for future multi-currency.
- Org timezone governs scheduled sends, daily jobs, due-date logic; storage is UTC.
- Backfill: 24 months Plaid history where available; all open + 12 months closed QBO invoices.
- CSV export: transactions, invoices, forecasts, reconciliation reports.

## Demo Mode

Signup lands in a dashboard seeded with a realistic fictional business (transactions, invoices, one MCA position, a shortfall scenario), all clearly badged (`is_demo`). Demo Mode is a *data* state (`organizations.demo_mode`), independent of the billing plan — free users can connect real integrations (no subscription needed); demo data clears with one confirmation as real data connects. The MCA sample position stays gated until the org upgrades to Pro.

## Testing

- **Mandatory unit tests for money math:** forecast engine (projection, due-date shifting, recurring application) and reconciliation engine (Heron revenue application, partial-month proration, variance) with edge cases (partial first/last months, multiple positions, refunds in period). These numbers go in emails to funders — they must be defensible.
- Integration tests: Stripe + Plaid webhook handlers (test fixtures), entitlements (every plan × every gated feature — `tests/entitlements.test.ts`).
- No external error monitoring v1: structured console/DB logging + internal admin failures view.

## Build Order & Status

1. ✅ **Phase 1** — Supabase schema + RLS, auth, org model, centralized entitlements.
2. ✅ **Phase 2** — App shell, demo-mode seed data, dashboard + module pages, `/upgrade` with Payment Links, deployed `stripe-webhook` (lifecycle verified live).
3. ✅ **Phase 3** — Onboarding wizard (company → questionnaire → scored recommendation → live payment detection → integration checklist), Finish-setup card. (Stripe Checkout/Portal env-gated pending `STRIPE_SECRET_KEY`; Payment Links remain checkout.)
4. ✅ **Phase 4** — Plaid Link + cursor sync + Heron enrichment (`plaid-webhook` JWT-verified, `heron-webhook` HMAC), Realtime transactions UI, demo-clear flow. Sandbox-verified end-to-end.
5. ✅ **Phase 5** — Forecast engine (`_shared/forecast-engine.ts`, pure + tested): payer-lateness shifting, recurring detection, manual items; `forecast_events` explainability; recompute on every sync.
6. ✅ **Phase 6** — QBO OAuth (`qbo-callback`) + invoice/bill sync + chase sequences (spec templates, builder, scheduled `chase-sender`, reply detection via `resend-inbound` + manual fallback), A/P push notices, customer timelines. Real sends verified.
7. ✅ **Phase 7** — Scenario engine (client-side instant recompute), builder, LLM parser (env-gated).
8. ✅ **Phase 8** — Alerts engine + editable thresholds, financing offer generation with lead-time viability, pg_cron → `daily-jobs` (refresh 4h / daily 6:00 UTC / chase 30min) with secret-authed invocation.
9. ✅ **Phase 9** — MCA end-to-end: upload → Claude extraction (env-gated, manual fallback) → confidence review → debit auto-matching → reconciliation engine (proration tested) → clause-gated refund emails (preview + approve, follow-up reminders) → gated positions dashboard. Verified live incl. real email.
10. ✅ **Phase 10** — CSV exports, org profile + team management, System health failures view, loading/error states, failure notifications.

**All phases complete.** Verification scripts in `scripts/` re-run the live end-to-end checks; `npm test` covers entitlements, both money engines, scenarios, alerts, chase, crypto.

**Post-launch — Free tier.** Business model changed: cash flow forecasting + live receivables are now **free by default** (`FREE_ENTITLEMENTS`, `integrationsEnabled: true`), and **A/R chase is the first paid unlock** (Starter+). Onboarding dropped the MCA questionnaire and the plan-selection/pre-payment steps (now company → connect). "demo" was removed as a billing state — billing is `free|starter|pro|premium`, data mode is `organizations.demo_mode`. Migration `20260706000008_free_tier.sql`. Starter/Pro/Premium access unchanged.
