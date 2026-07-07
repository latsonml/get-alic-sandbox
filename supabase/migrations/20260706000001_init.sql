-- ═══════════════════════════════════════════════════════════════════════════
-- Alic — initial schema
-- Conventions:
--   • every monetary amount is integer cents (bigint) + a currency code (USD v1)
--   • every timestamp is timestamptz (UTC); org-local logic uses organizations.timezone
--   • every org-scoped table has organization_id + RLS scoped to membership
--   • provider tokens live in integration_credentials (no client policies:
--     readable/writable only by the service role), encrypted at the app layer
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ─────────────────────────────────────────────────────────────────────────────
-- Enums
-- ─────────────────────────────────────────────────────────────────────────────
create type member_role as enum ('owner', 'admin', 'member');
create type integration_provider as enum ('quickbooks', 'plaid', 'heron', 'stripe');
create type integration_status as enum ('pending', 'connected', 'error', 'reauth_required', 'disconnected');
create type invoice_status as enum ('open', 'partially_paid', 'paid', 'voided');
create type bill_status as enum ('open', 'partially_paid', 'paid', 'voided');
create type sequence_direction as enum ('ar', 'ap');
create type chase_tone as enum ('friendly', 'firm', 'final');
create type chase_channel as enum ('email');
create type enrollment_status as enum ('active', 'paused', 'replied', 'paid', 'completed', 'cancelled');
create type email_status as enum ('queued', 'sent', 'delivered', 'opened', 'replied', 'bounced', 'failed');
create type forecast_line_source as enum ('invoice', 'bill', 'recurring', 'payroll', 'manual');
create type scenario_item_type as enum (
  'delayed_receivable', 'new_expense', 'new_hire', 'financing_draw', 'cost_cut',
  'one_time_expense', 'one_time_income'
);
create type alert_type as enum ('balance_threshold', 'negative_balance', 'runway_threshold', 'sync_failed');
create type financing_offer_type as enum (
  'collect_receivables', 'line_of_credit', 'sba_loan', 'term_loan', 'invoice_factoring'
);
create type mca_status as enum ('pending_review', 'active', 'paid_off', 'disputed', 'archived');
create type payment_frequency as enum ('daily', 'weekly');
create type reconciliation_status as enum ('draft', 'sent', 'funder_responded', 'refunded', 'disputed', 'closed');
create type plan_id as enum ('starter', 'pro', 'premium');
create type subscription_status as enum (
  'active', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused'
);
create type billing_interval as enum ('month', 'year');
create type job_status as enum ('running', 'success', 'failed');

-- ─────────────────────────────────────────────────────────────────────────────
-- updated_at trigger
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Core: organizations, profiles, membership
-- ─────────────────────────────────────────────────────────────────────────────
create table public.organizations (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  legal_name       text,
  industry         text,
  monthly_revenue_range text,
  team_size        text,
  timezone         text not null default 'America/New_York',
  currency         char(3) not null default 'USD',
  -- business identity used in email footers (compliance / professionalism)
  address_line1    text,
  address_line2    text,
  city             text,
  state            text,
  postal_code      text,
  phone            text,
  demo_mode        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text,
  avatar_url  text,
  default_organization_id uuid references public.organizations (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.organization_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            member_role not null default 'member',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index idx_org_members_user on public.organization_members (user_id);
create index idx_org_members_org on public.organization_members (organization_id);
create index idx_profiles_default_org on public.profiles (default_organization_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS helper functions (security definer to avoid policy recursion on
-- organization_members; private schema so they are not exposed over the API)
-- ─────────────────────────────────────────────────────────────────────────────
create schema if not exists private;

create or replace function private.is_org_member(org uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from organization_members
    where organization_id = org and user_id = (select auth.uid())
  );
$$;

create or replace function private.is_org_admin(org uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from organization_members
    where organization_id = org
      and user_id = (select auth.uid())
      and role in ('owner', 'admin')
  );
$$;

create or replace function private.shares_org_with(other_user uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from organization_members mine
    join organization_members theirs on theirs.organization_id = mine.organization_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = other_user
  );
$$;

revoke all on all functions in schema private from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.is_org_admin(uuid) to authenticated;
grant execute on function private.shares_org_with(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Integrations (status is member-visible; secrets never are)
-- ─────────────────────────────────────────────────────────────────────────────
create table public.integrations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider        integration_provider not null,
  status          integration_status not null default 'pending',
  -- provider-side identifier: QBO realm id, Plaid item id, Heron end-user id,
  -- Stripe customer id
  external_id     text,
  -- idempotent sync bookkeeping (Plaid transactions cursor, QBO CDC token, …)
  sync_cursor     text,
  last_synced_at  timestamptz,
  last_error      jsonb,
  settings        jsonb not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, provider, external_id)
);

create index idx_integrations_org on public.integrations (organization_id);

-- Service-role only: RLS enabled with NO policies. Payload is additionally
-- AES-256-GCM encrypted at the app layer before insert.
create table public.integration_credentials (
  id                uuid primary key default gen_random_uuid(),
  integration_id    uuid not null unique references public.integrations (id) on delete cascade,
  encrypted_payload text not null,
  key_version       int not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Banking (Plaid) + enrichment (Heron)
-- ─────────────────────────────────────────────────────────────────────────────
create table public.bank_accounts (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null references public.organizations (id) on delete cascade,
  integration_id          uuid references public.integrations (id) on delete set null,
  plaid_account_id        text,
  name                    text not null,
  official_name           text,
  mask                    text,
  account_type            text,          -- depository | credit | loan …
  account_subtype         text,          -- checking | savings | credit card …
  current_balance_cents   bigint,
  available_balance_cents bigint,
  currency                char(3) not null default 'USD',
  is_active               boolean not null default true,
  balance_as_of           timestamptz,
  is_demo                 boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (organization_id, plaid_account_id)
);

create index idx_bank_accounts_org on public.bank_accounts (organization_id);
create index idx_bank_accounts_integration on public.bank_accounts (integration_id);

create table public.bank_transactions (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  bank_account_id       uuid not null references public.bank_accounts (id) on delete cascade,
  plaid_transaction_id  text,
  -- signed cents: positive = money in, negative = money out
  amount_cents          bigint not null,
  currency              char(3) not null default 'USD',
  txn_date              date not null,
  name                  text not null,
  merchant_name         text,
  pending               boolean not null default false,
  removed               boolean not null default false,
  -- Heron enrichment
  heron_category        text,
  heron_merchant        text,
  heron_confidence      numeric(4, 3),
  heron_is_recurring    boolean,
  heron_recurring_group text,
  raw                   jsonb,
  is_demo               boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (organization_id, plaid_transaction_id)
);

create index idx_bank_txns_org_date on public.bank_transactions (organization_id, txn_date desc);
create index idx_bank_txns_account on public.bank_transactions (bank_account_id);
create index idx_bank_txns_merchant on public.bank_transactions (organization_id, heron_merchant);

create table public.heron_summaries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  month           date not null, -- first day of month
  revenue_cents   bigint not null default 0,
  expenses_cents  bigint not null default 0,
  net_cents       bigint not null default 0,
  category_totals jsonb not null default '{}',
  raw             jsonb,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, month)
);

create index idx_heron_summaries_org_month on public.heron_summaries (organization_id, month desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- A/R + A/P (QuickBooks)
-- ─────────────────────────────────────────────────────────────────────────────
create table public.invoices (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  qbo_id           text,
  doc_number       text,
  customer_ref     text,
  customer_name    text not null,
  customer_email   text,
  issue_date       date,
  due_date         date,
  amount_cents     bigint not null,
  balance_cents    bigint not null,
  currency         char(3) not null default 'USD',
  status           invoice_status not null default 'open',
  paid_at          timestamptz,
  memo             text,
  payment_link_url text, -- QB Payments link, or generated Stripe Payment Link
  raw              jsonb,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, qbo_id)
);

create index idx_invoices_org_due on public.invoices (organization_id, due_date);
create index idx_invoices_org_status on public.invoices (organization_id, status);
create index idx_invoices_customer on public.invoices (organization_id, customer_ref);

create table public.bills (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  qbo_id               text,
  doc_number           text,
  vendor_ref           text,
  vendor_name          text not null,
  vendor_email         text,
  issue_date           date,
  due_date             date,
  planned_payment_date date, -- user-scheduled outflow timing (A/P push)
  amount_cents         bigint not null,
  balance_cents        bigint not null,
  currency             char(3) not null default 'USD',
  status               bill_status not null default 'open',
  paid_at              timestamptz,
  memo                 text,
  raw                  jsonb,
  is_demo              boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, qbo_id)
);

create index idx_bills_org_due on public.bills (organization_id, due_date);
create index idx_bills_org_status on public.bills (organization_id, status);

-- ─────────────────────────────────────────────────────────────────────────────
-- Chase sequences (A/R) and push sequences (A/P)
-- ─────────────────────────────────────────────────────────────────────────────
create table public.chase_sequences (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null,
  description     text,
  direction       sequence_direction not null default 'ar',
  is_default      boolean not null default false,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_chase_sequences_org on public.chase_sequences (organization_id);

create table public.chase_steps (
  id               uuid primary key default gen_random_uuid(),
  sequence_id      uuid not null references public.chase_sequences (id) on delete cascade,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  position         int not null,
  -- days relative to the invoice/bill due date (negative = before due)
  delay_days       int not null,
  tone             chase_tone not null default 'friendly',
  channel          chase_channel not null default 'email',
  subject_template text not null,
  body_template    text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (sequence_id, position)
);

create index idx_chase_steps_sequence on public.chase_steps (sequence_id);
create index idx_chase_steps_org on public.chase_steps (organization_id);

create table public.chase_enrollments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  sequence_id      uuid not null references public.chase_sequences (id) on delete cascade,
  invoice_id       uuid references public.invoices (id) on delete cascade,
  bill_id          uuid references public.bills (id) on delete cascade,
  status           enrollment_status not null default 'active',
  current_step     int not null default 0,
  next_send_at     timestamptz,
  paused_at        timestamptz,
  replied_at       timestamptz,
  completed_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (num_nonnulls(invoice_id, bill_id) = 1)
);

-- one live enrollment per invoice / per bill
create unique index uq_active_enrollment_invoice
  on public.chase_enrollments (invoice_id) where status = 'active' and invoice_id is not null;
create unique index uq_active_enrollment_bill
  on public.chase_enrollments (bill_id) where status = 'active' and bill_id is not null;
create index idx_enrollments_org_status on public.chase_enrollments (organization_id, status);
create index idx_enrollments_next_send on public.chase_enrollments (next_send_at) where status = 'active';
create index idx_enrollments_sequence on public.chase_enrollments (sequence_id);
create index idx_enrollments_invoice on public.chase_enrollments (invoice_id);
create index idx_enrollments_bill on public.chase_enrollments (bill_id);

create table public.chase_emails (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  enrollment_id     uuid not null references public.chase_enrollments (id) on delete cascade,
  step_id           uuid references public.chase_steps (id) on delete set null,
  resend_message_id text,
  to_email          text not null,
  reply_to          text not null,
  subject           text not null,
  body_html         text not null,
  status            email_status not null default 'queued',
  sent_at           timestamptz,
  opened_at         timestamptz,
  replied_at        timestamptz,
  error             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_chase_emails_org on public.chase_emails (organization_id, sent_at desc);
create index idx_chase_emails_enrollment on public.chase_emails (enrollment_id);
create index idx_chase_emails_resend_id on public.chase_emails (resend_message_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Forecasting
-- ─────────────────────────────────────────────────────────────────────────────
create table public.forecasts (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  horizon_days       int not null default 90,
  base_balance_cents bigint not null,
  generated_at       timestamptz not null default now(),
  is_current         boolean not null default true,
  params             jsonb not null default '{}',
  created_at         timestamptz not null default now()
);

create index idx_forecasts_org_current on public.forecasts (organization_id, is_current);

create table public.forecast_lines (
  id                      uuid primary key default gen_random_uuid(),
  forecast_id             uuid not null references public.forecasts (id) on delete cascade,
  organization_id         uuid not null references public.organizations (id) on delete cascade,
  line_date               date not null,
  amount_cents            bigint not null, -- signed cash event on that day
  source                  forecast_line_source not null,
  source_id               uuid,            -- invoice/bill/recurring-group reference
  description             text,
  -- running end-of-day projection snapshot, populated by the engine
  projected_balance_cents bigint,
  created_at              timestamptz not null default now()
);

create index idx_forecast_lines_forecast_date on public.forecast_lines (forecast_id, line_date);
create index idx_forecast_lines_org_date on public.forecast_lines (organization_id, line_date);

-- user-added manual items persist across regenerated forecasts
create table public.manual_forecast_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null,
  amount_cents    bigint not null,
  item_date       date not null,
  recurrence      text not null default 'none', -- none | weekly | biweekly | monthly
  end_date        date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_manual_items_org_date on public.manual_forecast_items (organization_id, item_date);

-- ─────────────────────────────────────────────────────────────────────────────
-- Scenario modeling
-- ─────────────────────────────────────────────────────────────────────────────
create table public.scenarios (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null,
  description     text,
  is_enabled      boolean not null default false,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_scenarios_org on public.scenarios (organization_id);

create table public.scenario_items (
  id              uuid primary key default gen_random_uuid(),
  scenario_id     uuid not null references public.scenarios (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  item_type       scenario_item_type not null,
  name            text not null,
  amount_cents    bigint,
  start_date      date,
  end_date        date,
  shift_days      int,                          -- delayed_receivable
  recurrence      text not null default 'none', -- none | weekly | biweekly | monthly
  invoice_id      uuid references public.invoices (id) on delete set null,
  params          jsonb not null default '{}',  -- e.g. financing repayment schedule
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_scenario_items_scenario on public.scenario_items (scenario_id);
create index idx_scenario_items_org on public.scenario_items (organization_id);
create index idx_scenario_items_invoice on public.scenario_items (invoice_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Alerts + financing offers
-- ─────────────────────────────────────────────────────────────────────────────
create table public.alert_settings (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null unique references public.organizations (id) on delete cascade,
  min_balance_cents    bigint not null default 2500000, -- $25,000
  min_runway_days      int not null default 30,
  advance_warning_days int not null default 14,
  channels             jsonb not null default '{"email": true, "in_app": true}',
  enabled              boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.alerts (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null references public.organizations (id) on delete cascade,
  alert_type              alert_type not null,
  message                 text not null,
  projected_date          date,
  projected_balance_cents bigint,
  forecast_id             uuid references public.forecasts (id) on delete set null,
  fired_at                timestamptz not null default now(),
  acknowledged_at         timestamptz,
  resolved_at             timestamptz,
  created_at              timestamptz not null default now()
);

create index idx_alerts_org_fired on public.alerts (organization_id, fired_at desc);
create index idx_alerts_forecast on public.alerts (forecast_id);

create table public.financing_offers (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete cascade,
  offer_type            financing_offer_type not null,
  partner_name          text,
  headline              text not null,
  detail                text,
  amount_min_cents      bigint,
  amount_max_cents      bigint,
  est_time_to_fund_days int,
  cost_note             text, -- plain-language cost framing (educational, not advice)
  cta_url               text,
  alert_id              uuid references public.alerts (id) on delete set null,
  presented_at          timestamptz not null default now(),
  clicked_at            timestamptz,
  dismissed_at          timestamptz,
  metadata              jsonb not null default '{}',
  created_at            timestamptz not null default now()
);

create index idx_financing_offers_org on public.financing_offers (organization_id, presented_at desc);
create index idx_financing_offers_alert on public.financing_offers (alert_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- MCA reconciliation (flagship)
-- ─────────────────────────────────────────────────────────────────────────────
create table public.mca_positions (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations (id) on delete cascade,
  funder_name            text not null,
  funded_amount_cents    bigint not null,          -- purchase price
  factor_rate            numeric(6, 4) not null,   -- e.g. 1.3500
  payback_amount_cents   bigint not null,          -- receipts purchased
  specified_percentage   numeric(7, 6) not null,   -- fraction of receipts, e.g. 0.125000
  funded_date            date not null,
  reconciliation_email   text,
  payment_amount_cents   bigint,
  payment_frequency      payment_frequency,
  currency               char(3) not null default 'USD',
  contract_file_path     text,                     -- Supabase Storage object path
  -- per-field LLM extraction output: { field: { value, confidence } }
  extraction             jsonb,
  reconciliation_clause_found   boolean,
  reconciliation_clause_text    text,
  reconciliation_clause_section text,
  reconciliation_procedure      text,              -- stated procedure / deadline, if any
  status                 mca_status not null default 'pending_review',
  is_demo                boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index idx_mca_positions_org on public.mca_positions (organization_id, status);
create index idx_mca_positions_funded_date on public.mca_positions (funded_date);

create table public.mca_payments (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  position_id         uuid not null references public.mca_positions (id) on delete cascade,
  bank_transaction_id uuid unique references public.bank_transactions (id) on delete set null,
  amount_cents        bigint not null, -- positive = debit paid to funder
  payment_date        date not null,
  matched_by          text not null default 'auto', -- auto | manual
  confirmed           boolean not null default false,
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index idx_mca_payments_position_date on public.mca_payments (position_id, payment_date);
create index idx_mca_payments_org on public.mca_payments (organization_id);

create table public.reconciliations (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations (id) on delete cascade,
  position_id            uuid not null references public.mca_positions (id) on delete cascade,
  period_start           date not null,
  period_end             date not null,
  revenue_cents          bigint not null, -- Heron-derived, prorated for partial months
  calculated_owed_cents  bigint not null, -- revenue × specified_percentage
  actual_paid_cents      bigint not null, -- confirmed funder debits in period
  variance_cents         bigint not null, -- actual_paid − calculated_owed (positive = overpaid)
  -- full transparency: Heron monthly figures + prorations used in the math
  methodology            jsonb not null default '{}',
  status                 reconciliation_status not null default 'draft',
  refunded_amount_cents  bigint,
  is_demo                boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index idx_reconciliations_org on public.reconciliations (organization_id, period_start desc);
create index idx_reconciliations_position on public.reconciliations (position_id);

create table public.reconciliation_emails (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  reconciliation_id  uuid not null references public.reconciliations (id) on delete cascade,
  resend_message_id  text,
  sent_to            text not null,
  reply_to           text not null,
  subject            text not null,
  body_html          text not null,
  status             email_status not null default 'queued',
  sent_at            timestamptz,
  followup_due_at    timestamptz,
  error              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index idx_recon_emails_org on public.reconciliation_emails (organization_id, sent_at desc);
create index idx_recon_emails_recon on public.reconciliation_emails (reconciliation_id);
create index idx_recon_emails_followup on public.reconciliation_emails (followup_due_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- Billing + entitlements
-- ─────────────────────────────────────────────────────────────────────────────
create table public.subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null unique references public.organizations (id) on delete cascade,
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  plan                   plan_id,
  status                 subscription_status,
  billing_interval       billing_interval,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  payment_failed_at      timestamptz,
  grace_period_ends_at   timestamptz,
  raw                    jsonb,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

-- resolved entitlements: the persisted output of the one entitlements module.
-- Written only by the server (Stripe webhook / getEntitlements); clients read.
create table public.entitlements (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  plan            text not null default 'demo', -- demo | starter | pro | premium
  state           text not null default 'demo', -- demo | active | grace | readonly
  features        jsonb not null default '{}',
  computed_at     timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Onboarding, notifications, audit, job logging
-- ─────────────────────────────────────────────────────────────────────────────
create table public.onboarding_state (
  organization_id  uuid primary key references public.organizations (id) on delete cascade,
  current_step     text not null default 'company',
  answers          jsonb not null default '{}',
  recommended_plan plan_id,
  completed_at     timestamptz,
  demo_cleared_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid references auth.users (id) on delete cascade, -- null = org-wide
  notif_type      text not null,
  title           text not null,
  body            text,
  link            text,
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);

create index idx_notifications_org_created on public.notifications (organization_id, created_at desc);
create index idx_notifications_user on public.notifications (user_id);

create table public.audit_log (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_user_id   uuid references auth.users (id) on delete set null,
  action          text not null,   -- e.g. contract.uploaded, reconciliation.email_sent, member.added
  target_type     text,
  target_id       text,
  metadata        jsonb not null default '{}',
  created_at      timestamptz not null default now()
);

create index idx_audit_log_org_created on public.audit_log (organization_id, created_at desc);
create index idx_audit_log_actor on public.audit_log (actor_user_id);

-- scheduled/queued job runs incl. dead-letter records (no external monitoring in v1)
create table public.job_runs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  job_name        text not null,
  status          job_status not null default 'running',
  attempts        int not null default 1,
  payload         jsonb,
  error           text,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  created_at      timestamptz not null default now()
);

create index idx_job_runs_name_started on public.job_runs (job_name, started_at desc);
create index idx_job_runs_org on public.job_runs (organization_id);
create index idx_job_runs_failed on public.job_runs (status, started_at desc) where status = 'failed';

-- structured log of external API calls (Plaid, QBO, Heron, Stripe, Resend, Anthropic)
create table public.external_api_logs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  provider        text not null,
  endpoint        text not null,
  ok              boolean not null,
  status_code     int,
  duration_ms     int,
  error           text,
  created_at      timestamptz not null default now()
);

create index idx_api_logs_provider_created on public.external_api_logs (provider, created_at desc);
create index idx_api_logs_org on public.external_api_logs (organization_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- updated_at triggers
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations','profiles','organization_members','integrations',
    'integration_credentials','bank_accounts','bank_transactions','heron_summaries',
    'invoices','bills','chase_sequences','chase_steps','chase_enrollments',
    'chase_emails','manual_forecast_items','scenarios','scenario_items',
    'alert_settings','mca_positions','mca_payments','reconciliations',
    'reconciliation_emails','subscriptions','entitlements','onboarding_state'
  ]
  loop
    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- New-user bootstrap: create a profile row for every auth signup
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────────────────────
-- Org creation RPC: org + owner membership + default settings rows, atomically.
-- Security definer so it can insert rows the caller couldn't yet (no membership).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.create_organization(
  p_name     text,
  p_timezone text default 'America/New_York'
)
returns public.organizations
language plpgsql security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_org  public.organizations;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'organization name is required';
  end if;

  insert into organizations (name, timezone)
  values (trim(p_name), coalesce(nullif(p_timezone, ''), 'America/New_York'))
  returning * into v_org;

  insert into organization_members (organization_id, user_id, role)
  values (v_org.id, v_user, 'owner');

  insert into alert_settings (organization_id) values (v_org.id);
  insert into onboarding_state (organization_id) values (v_org.id);
  -- demo entitlements until the entitlements module recomputes on subscribe
  insert into entitlements (organization_id, plan, state, features)
  values (v_org.id, 'demo', 'demo', '{}');

  update profiles set default_organization_id = v_org.id where id = v_user;

  insert into audit_log (organization_id, actor_user_id, action, metadata)
  values (v_org.id, v_user, 'organization.created', jsonb_build_object('name', v_org.name));

  return v_org;
end;
$$;

revoke all on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Guard: an organization must always keep at least one owner
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.ensure_owner_remains()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if not exists (
      select 1 from organization_members
      where organization_id = old.organization_id
        and role = 'owner'
        and id <> old.id
    ) then
      raise exception 'organization must have at least one owner';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger enforce_owner_remains
  before update or delete on public.organization_members
  for each row execute function public.ensure_owner_remains();

-- ─────────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.organizations          enable row level security;
alter table public.profiles               enable row level security;
alter table public.organization_members   enable row level security;
alter table public.integrations           enable row level security;
alter table public.integration_credentials enable row level security;
alter table public.bank_accounts          enable row level security;
alter table public.bank_transactions      enable row level security;
alter table public.heron_summaries        enable row level security;
alter table public.invoices               enable row level security;
alter table public.bills                  enable row level security;
alter table public.chase_sequences        enable row level security;
alter table public.chase_steps            enable row level security;
alter table public.chase_enrollments      enable row level security;
alter table public.chase_emails           enable row level security;
alter table public.forecasts              enable row level security;
alter table public.forecast_lines         enable row level security;
alter table public.manual_forecast_items  enable row level security;
alter table public.scenarios              enable row level security;
alter table public.scenario_items         enable row level security;
alter table public.alert_settings         enable row level security;
alter table public.alerts                 enable row level security;
alter table public.financing_offers       enable row level security;
alter table public.mca_positions          enable row level security;
alter table public.mca_payments           enable row level security;
alter table public.reconciliations        enable row level security;
alter table public.reconciliation_emails  enable row level security;
alter table public.subscriptions          enable row level security;
alter table public.entitlements           enable row level security;
alter table public.onboarding_state       enable row level security;
alter table public.notifications          enable row level security;
alter table public.audit_log              enable row level security;
alter table public.job_runs               enable row level security;
alter table public.external_api_logs      enable row level security;

-- organizations: members read; admins update; creation only via RPC;
-- deletion only via the account-close flow (service role)
create policy org_select on public.organizations
  for select to authenticated using (private.is_org_member(id));
create policy org_update on public.organizations
  for update to authenticated
  using (private.is_org_admin(id)) with check (private.is_org_admin(id));

-- profiles: own row + teammates (read-only for teammates)
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_org_with(id));
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- membership: members can see the roster; admins manage it
create policy members_select on public.organization_members
  for select to authenticated using (private.is_org_member(organization_id));
create policy members_insert on public.organization_members
  for insert to authenticated with check (private.is_org_admin(organization_id));
create policy members_update on public.organization_members
  for update to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));
create policy members_delete on public.organization_members
  for delete to authenticated
  using (
    private.is_org_admin(organization_id)
    or user_id = (select auth.uid()) -- leave org
  );

-- integrations: members see status; admins connect/disconnect
create policy integrations_select on public.integrations
  for select to authenticated using (private.is_org_member(organization_id));
create policy integrations_admin_write on public.integrations
  for all to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));

-- integration_credentials: NO policies — service role only, by design.

-- synced/derived data: members read; only the service role (sync pipelines,
-- forecast engine, webhooks) writes
create policy bank_accounts_select on public.bank_accounts
  for select to authenticated using (private.is_org_member(organization_id));
create policy bank_transactions_select on public.bank_transactions
  for select to authenticated using (private.is_org_member(organization_id));
create policy heron_summaries_select on public.heron_summaries
  for select to authenticated using (private.is_org_member(organization_id));
create policy invoices_select on public.invoices
  for select to authenticated using (private.is_org_member(organization_id));
create policy bills_select on public.bills
  for select to authenticated using (private.is_org_member(organization_id));
-- bills: members may schedule payment timing (A/P push) — restrict to updates
create policy bills_update on public.bills
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy forecasts_select on public.forecasts
  for select to authenticated using (private.is_org_member(organization_id));
create policy forecast_lines_select on public.forecast_lines
  for select to authenticated using (private.is_org_member(organization_id));

-- operational tables: full member access
create policy chase_sequences_all on public.chase_sequences
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy chase_steps_all on public.chase_steps
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy chase_enrollments_all on public.chase_enrollments
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy chase_emails_select on public.chase_emails
  for select to authenticated using (private.is_org_member(organization_id));
create policy manual_forecast_items_all on public.manual_forecast_items
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy scenarios_all on public.scenarios
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy scenario_items_all on public.scenario_items
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy alert_settings_select on public.alert_settings
  for select to authenticated using (private.is_org_member(organization_id));
create policy alert_settings_write on public.alert_settings
  for update to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));
create policy alerts_select on public.alerts
  for select to authenticated using (private.is_org_member(organization_id));
create policy alerts_update on public.alerts
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy financing_offers_select on public.financing_offers
  for select to authenticated using (private.is_org_member(organization_id));
create policy financing_offers_update on public.financing_offers
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));

-- MCA: members manage positions and payment tagging; reconciliation rows are
-- produced by the engine (service role) but users may update status fields
create policy mca_positions_all on public.mca_positions
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy mca_payments_all on public.mca_payments
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy reconciliations_select on public.reconciliations
  for select to authenticated using (private.is_org_member(organization_id));
create policy reconciliations_update on public.reconciliations
  for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy recon_emails_select on public.reconciliation_emails
  for select to authenticated using (private.is_org_member(organization_id));

-- billing: read-only to members; Stripe webhook (service role) writes
create policy subscriptions_select on public.subscriptions
  for select to authenticated using (private.is_org_member(organization_id));
create policy entitlements_select on public.entitlements
  for select to authenticated using (private.is_org_member(organization_id));

-- onboarding: members read/write their org's progress
create policy onboarding_all on public.onboarding_state
  for all to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));

-- notifications: org-wide (user_id null) or personally addressed
create policy notifications_select on public.notifications
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and (user_id is null or user_id = (select auth.uid()))
  );
create policy notifications_update on public.notifications
  for update to authenticated
  using (
    private.is_org_member(organization_id)
    and (user_id is null or user_id = (select auth.uid()))
  )
  with check (private.is_org_member(organization_id));

-- audit + job logs: admins read; service role writes
create policy audit_log_select on public.audit_log
  for select to authenticated using (private.is_org_admin(organization_id));
create policy job_runs_select on public.job_runs
  for select to authenticated
  using (organization_id is not null and private.is_org_admin(organization_id));
create policy api_logs_select on public.external_api_logs
  for select to authenticated
  using (organization_id is not null and private.is_org_admin(organization_id));

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage: private bucket for MCA contract uploads.
-- Object path convention: <organization_id>/<position_or_upload_id>/<filename>
-- ─────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'contracts', 'contracts', false,
  26214400, -- 25 MB
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic']
)
on conflict (id) do nothing;

create policy contracts_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'contracts'
    and private.is_org_member(((storage.foldername(name))[1])::uuid)
  );

create policy contracts_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'contracts'
    and private.is_org_member(((storage.foldername(name))[1])::uuid)
  );

create policy contracts_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'contracts'
    and private.is_org_admin(((storage.foldername(name))[1])::uuid)
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- Realtime: allow clients to subscribe to live sync updates
-- ─────────────────────────────────────────────────────────────────────────────
alter publication supabase_realtime add table public.bank_transactions;
alter publication supabase_realtime add table public.bank_accounts;
alter publication supabase_realtime add table public.invoices;
alter publication supabase_realtime add table public.integrations;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.entitlements;
