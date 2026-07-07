-- Scheduled jobs: pg_cron fires Edge Functions through pg_net. The function
-- URL base and the shared jobs secret live in private.job_config (populated
-- at deploy time via the service-role-only RPC below — never in the repo).

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists private.job_config (
  key   text primary key,
  value text not null
);

create or replace function public.set_job_config(p_key text, p_value text)
returns void
language sql security definer
set search_path = public
as $$
  insert into private.job_config (key, value)
  values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
$$;

revoke all on function public.set_job_config(text, text) from public, anon, authenticated;

create or replace function private.invoke_edge_job(p_function text, p_body jsonb default '{}'::jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_base   text;
  v_secret text;
begin
  select value into v_base from private.job_config where key = 'functions_base_url';
  select value into v_secret from private.job_config where key = 'jobs_secret';
  if v_base is null or v_secret is null then
    raise notice 'job_config missing; skipping % invocation', p_function;
    return;
  end if;
  perform net.http_post(
    url := v_base || '/' || p_function,
    headers := jsonb_build_object('content-type', 'application/json', 'x-jobs-secret', v_secret),
    body := p_body,
    timeout_milliseconds := 300000
  );
end;
$$;

-- integration refresh every 4 hours; forecast + alerts daily at 06:00 UTC;
-- chase emails every 30 minutes (org-local send times are computed per row)
select cron.schedule('alic-refresh', '0 */4 * * *',
  $$select private.invoke_edge_job('daily-jobs', '{"task":"refresh"}'::jsonb)$$);
select cron.schedule('alic-daily', '0 6 * * *',
  $$select private.invoke_edge_job('daily-jobs', '{"task":"daily"}'::jsonb)$$);
select cron.schedule('alic-chase', '*/30 * * * *',
  $$select private.invoke_edge_job('chase-sender', '{}'::jsonb)$$);
