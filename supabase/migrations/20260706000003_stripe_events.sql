-- Stripe webhook event log: idempotency (primary key = event id), audit trail,
-- and out-of-order replay (subscription events arriving before the checkout
-- session that maps customer → org wait here unprocessed).
-- Service-role only: RLS enabled, no policies.

create table public.stripe_webhook_events (
  id          text primary key, -- evt_…
  event_type  text not null,
  customer_id text,
  payload     jsonb not null,
  processed   boolean not null default false,
  error       text,
  created_at  timestamptz not null default now(),
  processed_at timestamptz
);

create index idx_stripe_events_pending
  on public.stripe_webhook_events (customer_id, created_at)
  where not processed;
create index idx_stripe_events_created
  on public.stripe_webhook_events (created_at desc);

alter table public.stripe_webhook_events enable row level security;
