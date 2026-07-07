-- Explainability layer for the forecast engine: the sparse cash events behind
-- each daily projection ("why does the line dip on the 14th?").

create table public.forecast_events (
  id              uuid primary key default gen_random_uuid(),
  forecast_id     uuid not null references public.forecasts (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_date      date not null,
  amount_cents    bigint not null,
  source          forecast_line_source not null,
  source_id       uuid,
  description     text,
  created_at      timestamptz not null default now()
);

create index idx_forecast_events_forecast_date on public.forecast_events (forecast_id, event_date);
create index idx_forecast_events_org on public.forecast_events (organization_id);

alter table public.forecast_events enable row level security;

create policy forecast_events_select on public.forecast_events
  for select to authenticated using (private.is_org_member(organization_id));
