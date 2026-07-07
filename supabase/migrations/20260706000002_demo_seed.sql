-- ═══════════════════════════════════════════════════════════════════════════
-- Demo Mode seed: a realistic fictional business (Harbor & Main Coffee
-- Roasters) generated relative to current_date, so demo data is always fresh.
-- Every row carries is_demo = true where the column exists; everything is
-- removed by private.clear_demo_data() when real integrations connect.
--
-- Internal consistency is the point: heron_summaries are aggregated from the
-- seeded transactions, and reconciliation math is computed from those
-- summaries + the seeded funder debits — the same way the real engine will.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function private.seed_demo_data(p_org uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_checking uuid;
  v_payroll  uuid;
  v_savings  uuid;
  v_position uuid;
  v_forecast uuid;
  v_alert    uuid;
  v_scenario uuid;
  v_inv_bluebottle uuid;
  v_today    date := current_date;
  v_base_balance_cents bigint := 13257000; -- $132,570.00 across accounts
  v_buffer_cents       bigint := 2500000;  -- $25,000 minimum-balance buffer
  v_low_day  int := 47;
  v_breach_day int := 45;
begin
  -- ── Bank accounts ──────────────────────────────────────────────────────────
  insert into bank_accounts (organization_id, name, official_name, mask, account_type,
    account_subtype, current_balance_cents, available_balance_cents, balance_as_of, is_demo)
  values (p_org, 'Operating Checking', 'Business Complete Checking', '4821', 'depository',
    'checking', 6845000, 6845000, now(), true)
  returning id into v_checking;

  insert into bank_accounts (organization_id, name, official_name, mask, account_type,
    account_subtype, current_balance_cents, available_balance_cents, balance_as_of, is_demo)
  values (p_org, 'Payroll Checking', 'Business Payroll Checking', '7302', 'depository',
    'checking', 2412000, 2412000, now(), true)
  returning id into v_payroll;

  insert into bank_accounts (organization_id, name, official_name, mask, account_type,
    account_subtype, current_balance_cents, available_balance_cents, balance_as_of, is_demo)
  values (p_org, 'Business Savings', 'Business Premium Savings', '9914', 'depository',
    'savings', 4000000, 4000000, now(), true)
  returning id into v_savings;

  -- ── Transactions: last 182 days ────────────────────────────────────────────
  -- Card settlement deposits, weekdays. Older deposits run slightly higher so
  -- the revenue trend visibly declines (the MCA overpayment story).
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, is_demo)
  select p_org, v_checking,
    (220000 + abs(hashtext(p_org::text || gs::text)) % 160000
      + 500 * (v_today - gs::date))::bigint,
    gs, 'SQUARE INC DES:SETTLEMENT', 'Square', 'revenue', 'Square', 0.98, false, true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  where extract(isodow from gs) between 1 and 5;

  -- Wholesale invoice payments, ~15th of each month
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, is_demo)
  select p_org, v_checking,
    (800000 + abs(hashtext(p_org::text || 'wholesale' || gs::text)) % 400000)::bigint,
    gs, 'ACH CREDIT BLUE BOTTLE DIST', 'Blue Bottle Distribution', 'revenue',
    'Blue Bottle Distribution', 0.96, false, true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  where extract(day from gs) = 15;

  -- Payroll (Gusto), every 14 days, from the payroll account
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, heron_recurring_group, is_demo)
  select p_org, v_payroll, -1420000, gs,
    'GUSTO PAY 872231', 'Gusto', 'payroll', 'Gusto', 0.99, true, 'demo-payroll', true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  where (v_today - gs::date) % 14 = 3;

  -- Rent, 1st of month
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, heron_recurring_group, is_demo)
  select p_org, v_checking, -650000, gs,
    'ROAST HOUSE PROPERTY MGMT', 'Roast House Property Mgmt', 'rent',
    'Roast House Property Mgmt', 0.99, true, 'demo-rent', true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  where extract(day from gs) = 1;

  -- Green coffee supplier, Tuesdays
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, is_demo)
  select p_org, v_checking,
    -(180000 + abs(hashtext(p_org::text || 'beans' || gs::text)) % 120000)::bigint,
    gs, 'ROYAL COFFEE NY LLC', 'Royal Coffee NY', 'inventory', 'Royal Coffee NY',
    0.95, false, true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  where extract(isodow from gs) = 2;

  -- SaaS subscriptions (5th, 7th, 9th) + utilities (20th) + insurance (12th)
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, heron_recurring_group, is_demo)
  select p_org, v_checking, t.amount, gs, t.txn_name, t.merchant, t.category, t.merchant,
    0.99, true, t.grp, true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  cross join lateral (values
    (5,  -29900::bigint, 'SHOPIFY MONTHLY',      'Shopify',                'software',  'demo-shopify'),
    (7,  -8500::bigint,  'INTUIT QBOOKS ONLINE', 'QuickBooks',             'software',  'demo-qbo'),
    (9,  -12000::bigint, 'SLACK TECHNOLOGIES',   'Slack',                  'software',  'demo-slack'),
    (20, -43000::bigint, 'CASCADIA POWER LIGHT', 'Cascadia Power & Light', 'utilities', 'demo-utilities'),
    (12, -38000::bigint, 'BRIGHTLINE INS PREM',  'Brightline Insurance',   'insurance', 'demo-insurance')
  ) t(dom, amount, txn_name, merchant, category, grp)
  where extract(day from gs) = t.dom;

  -- MCA weekly debit, Mondays — the funder-payment detection story
  insert into bank_transactions (organization_id, bank_account_id, amount_cents, txn_date,
    name, merchant_name, heron_category, heron_merchant, heron_confidence,
    heron_is_recurring, heron_recurring_group, is_demo)
  select p_org, v_checking, -287500, gs,
    'RAPID ADVANCE FUNDING ACH', 'Rapid Advance Funding', 'loan_payment',
    'Rapid Advance Funding', 0.97, true, 'demo-mca', true
  from generate_series(v_today - 182, v_today - 1, interval '1 day') g(gs)
  where extract(isodow from gs) = 1;

  -- ── Heron monthly summaries: aggregated from the transactions above ────────
  insert into heron_summaries (organization_id, month, revenue_cents, expenses_cents,
    net_cents, category_totals, is_demo)
  select p_org, m.month, m.revenue, m.expenses, m.net,
    coalesce(
      (select jsonb_object_agg(c.heron_category, c.total)
       from (
         select bt2.heron_category, -sum(bt2.amount_cents) as total
         from bank_transactions bt2
         where bt2.organization_id = p_org
           and bt2.amount_cents < 0
           and date_trunc('month', bt2.txn_date)::date = m.month
         group by bt2.heron_category
       ) c),
      '{}'::jsonb),
    true
  from (
    select date_trunc('month', txn_date)::date as month,
      coalesce(sum(amount_cents) filter (where amount_cents > 0), 0) as revenue,
      coalesce(-sum(amount_cents) filter (where amount_cents < 0), 0) as expenses,
      coalesce(sum(amount_cents), 0) as net
    from bank_transactions
    where organization_id = p_org
    group by 1
  ) m;

  -- ── Invoices (A/R) ─────────────────────────────────────────────────────────
  -- Overdue: Blue Bottle $18,500 (32d), Cascade $9,750 (18d), Fern & Ivy $4,200 (6d)
  insert into invoices (organization_id, doc_number, customer_ref, customer_name,
    customer_email, issue_date, due_date, amount_cents, balance_cents, status, is_demo)
  values
    (p_org, '1042', 'demo-bluebottle', 'Blue Bottle Distribution',
     'ap@bluebottledist-demo.com', v_today - 62, v_today - 32, 1850000, 1850000, 'open', true),
    (p_org, '1047', 'demo-cascade', 'Cascade Hotel Group',
     'invoices@cascadehotels-demo.com', v_today - 48, v_today - 18, 975000, 975000, 'open', true),
    (p_org, '1051', 'demo-fernivy', 'Fern & Ivy Cafés',
     'accounts@fernivy-demo.com', v_today - 36, v_today - 6, 420000, 420000, 'open', true),
    (p_org, '1054', 'demo-harborview', 'Harborview Restaurants',
     'ap@harborview-demo.com', v_today - 21, v_today + 9, 680000, 680000, 'open', true),
    (p_org, '1055', 'demo-bluebottle', 'Blue Bottle Distribution',
     'ap@bluebottledist-demo.com', v_today - 14, v_today + 16, 540000, 540000, 'open', true),
    (p_org, '1056', 'demo-meridian', 'Meridian Grocers',
     'ap@meridiangrocers-demo.com', v_today - 6, v_today + 24, 395000, 395000, 'open', true),
    (p_org, '1031', 'demo-meridian', 'Meridian Grocers',
     'ap@meridiangrocers-demo.com', v_today - 96, v_today - 66, 890000, 0, 'paid', true),
    (p_org, '1035', 'demo-cascade', 'Cascade Hotel Group',
     'invoices@cascadehotels-demo.com', v_today - 84, v_today - 54, 1125000, 0, 'paid', true),
    (p_org, '1038', 'demo-harborview', 'Harborview Restaurants',
     'ap@harborview-demo.com', v_today - 75, v_today - 45, 610000, 0, 'paid', true),
    (p_org, '1040', 'demo-bluebottle', 'Blue Bottle Distribution',
     'ap@bluebottledist-demo.com', v_today - 70, v_today - 40, 1480000, 0, 'paid', true);

  update invoices set paid_at = (due_date - 2)::timestamptz
  where organization_id = p_org and status = 'paid';

  select id into v_inv_bluebottle
  from invoices where organization_id = p_org and doc_number = '1042';

  -- ── Bills (A/P) ────────────────────────────────────────────────────────────
  insert into bills (organization_id, doc_number, vendor_ref, vendor_name, vendor_email,
    issue_date, due_date, planned_payment_date, amount_cents, balance_cents, status, is_demo)
  values
    (p_org, 'RH-JUL', 'demo-roasthouse', 'Roast House Property Mgmt',
     'billing@roasthouse-demo.com', v_today - 12, v_today + 3, v_today + 3, 650000, 650000, 'open', true),
    (p_org, 'RC-8841', 'demo-royal', 'Royal Coffee NY',
     'ar@royalcoffee-demo.com', v_today - 8, v_today + 12, v_today + 12, 820000, 820000, 'open', true),
    (p_org, 'PP-2205', 'demo-pacific', 'Pacific Packaging Co.',
     'billing@pacificpack-demo.com', v_today - 5, v_today + 18, null, 285000, 285000, 'open', true),
    (p_org, 'CU-0692', 'demo-cascadia', 'Cascadia Power & Light',
     'pay@cascadiapl-demo.com', v_today - 10, v_today + 8, v_today + 8, 43000, 43000, 'open', true),
    (p_org, 'BI-5570', 'demo-brightline', 'Brightline Insurance',
     'premiums@brightline-demo.com', v_today - 9, v_today + 15, null, 38000, 38000, 'open', true);

  -- ── MCA position + detected payments ───────────────────────────────────────
  insert into mca_positions (organization_id, funder_name, funded_amount_cents, factor_rate,
    payback_amount_cents, specified_percentage, funded_date, reconciliation_email,
    payment_amount_cents, payment_frequency, contract_file_path, extraction,
    reconciliation_clause_found, reconciliation_clause_text, reconciliation_clause_section,
    reconciliation_procedure, status, is_demo)
  values (
    p_org, 'Rapid Advance Funding', 15000000, 1.3800, 20700000, 0.120000,
    v_today - 210, 'reconciliations@rapidadvance-demo.com', 287500, 'weekly', null,
    jsonb_build_object(
      'funded_amount',        jsonb_build_object('value', 15000000, 'confidence', 0.98),
      'factor_rate',          jsonb_build_object('value', 1.38, 'confidence', 0.97),
      'payback_amount',       jsonb_build_object('value', 20700000, 'confidence', 0.98),
      'specified_percentage', jsonb_build_object('value', 0.12, 'confidence', 0.94),
      'funded_date',          jsonb_build_object('value', (v_today - 210)::text, 'confidence', 0.99),
      'reconciliation_email', jsonb_build_object('value', 'reconciliations@rapidadvance-demo.com', 'confidence', 0.91),
      'payment_amount',       jsonb_build_object('value', 287500, 'confidence', 0.96),
      'payment_frequency',    jsonb_build_object('value', 'weekly', 'confidence', 0.96),
      'funder_name',          jsonb_build_object('value', 'Rapid Advance Funding', 'confidence', 0.99)
    ),
    true,
    'Upon Merchant''s request, Purchaser shall reconcile the amounts remitted hereunder against the Specified Percentage of Merchant''s actual receipts for the applicable period, and shall credit or refund any amounts collected in excess thereof within ten (10) business days.',
    'Section 4(c)',
    'Written request to reconciliations@; adjustment within 10 business days.',
    'active', true)
  returning id into v_position;

  insert into mca_payments (organization_id, position_id, bank_transaction_id, amount_cents,
    payment_date, matched_by, confirmed, is_demo)
  select p_org, v_position, bt.id, -bt.amount_cents, bt.txn_date, 'auto', true, true
  from bank_transactions bt
  where bt.organization_id = p_org and bt.heron_merchant = 'Rapid Advance Funding';

  -- ── Reconciliations: computed from Heron summaries + detected debits, the
  --    same math the real engine runs (revenue × specified % vs. actual paid) ─
  -- Refunded example: 3 full months ago. Draft awaiting review: last month.
  insert into reconciliations (organization_id, position_id, period_start, period_end,
    revenue_cents, calculated_owed_cents, actual_paid_cents, variance_cents, methodology,
    status, refunded_amount_cents, is_demo)
  select p_org, v_position, hs.month,
    (hs.month + interval '1 month' - interval '1 day')::date,
    hs.revenue_cents,
    round(hs.revenue_cents * 0.12)::bigint,
    paid.total,
    paid.total - round(hs.revenue_cents * 0.12)::bigint,
    jsonb_build_object(
      'source', 'heron_summaries',
      'months', jsonb_build_array(jsonb_build_object(
        'month', to_char(hs.month, 'YYYY-MM'),
        'revenue_cents', hs.revenue_cents,
        'proration', 'full month')),
      'specified_percentage', 0.12),
    case when hs.month = date_trunc('month', v_today - interval '3 months')::date
         then 'refunded'::reconciliation_status else 'draft'::reconciliation_status end,
    case when hs.month = date_trunc('month', v_today - interval '3 months')::date
         then paid.total - round(hs.revenue_cents * 0.12)::bigint else null end,
    true
  from heron_summaries hs
  cross join lateral (
    select coalesce(sum(mp.amount_cents), 0)::bigint as total
    from mca_payments mp
    where mp.organization_id = p_org
      and mp.position_id = v_position
      and mp.payment_date >= hs.month
      and mp.payment_date < (hs.month + interval '1 month')::date
  ) paid
  where hs.organization_id = p_org
    and hs.month in (
      date_trunc('month', v_today - interval '3 months')::date,
      date_trunc('month', v_today - interval '1 month')::date
    );

  -- ── Baseline forecast: 90 days, dips below the buffer around day 45 ────────
  insert into forecasts (organization_id, horizon_days, base_balance_cents, is_current, params)
  values (p_org, 90, v_base_balance_cents, true,
    jsonb_build_object('buffer_cents', v_buffer_cents, 'demo', true))
  returning id into v_forecast;

  insert into forecast_lines (forecast_id, organization_id, line_date, amount_cents,
    source, description, projected_balance_cents)
  select v_forecast, p_org, v_today + d,
    case when d <= v_low_day then -243000 else 310000 end,
    'manual',
    'Demo baseline',
    case when d <= v_low_day
      then v_base_balance_cents - 243000::bigint * d
      else v_base_balance_cents - 243000::bigint * v_low_day + 310000::bigint * (d - v_low_day)
    end
  from generate_series(1, 90) d;

  -- ── Active shortfall alert + financing offers ──────────────────────────────
  insert into alerts (organization_id, alert_type, message, projected_date,
    projected_balance_cents, forecast_id)
  values (p_org, 'balance_threshold',
    'Your balance is projected to fall below $25,000 on '
      || to_char(v_today + v_breach_day, 'Mon FMDD')
      || ' — ' || v_breach_day || ' days from now.',
    v_today + v_breach_day,
    v_base_balance_cents - 243000::bigint * v_breach_day,
    v_forecast)
  returning id into v_alert;

  insert into financing_offers (organization_id, offer_type, partner_name, headline, detail,
    amount_min_cents, amount_max_cents, est_time_to_fund_days, cost_note, cta_url, alert_id)
  values
    (p_org, 'collect_receivables', null, 'Collect your overdue A/R first',
     'You have $32,450 in overdue invoices. Chasing them costs nothing and needs no approval.',
     3245000, 3245000, 7, 'Free — it''s already your money.', '/invoices', v_alert),
    (p_org, 'line_of_credit', 'Placeholder Partner', 'Business line of credit',
     'Draw only what you need, repay as cash comes in. Healthiest borrowing option for short gaps.',
     2500000, 10000000, 10, 'Typically 8–24% APR.', null, v_alert),
    (p_org, 'term_loan', 'Placeholder Partner', 'Term loan',
     'Fixed monthly payments over 1–5 years. Good for planned investments, workable for gaps.',
     5000000, 25000000, 14, 'Typically 9–28% APR.', null, v_alert),
    (p_org, 'invoice_factoring', 'Placeholder Partner', 'Invoice factoring',
     'Advance against your open invoices. Fast, but you give up 1–5% of each invoice.',
     1000000, 5000000, 4, 'Effective cost 15–35% APR equivalent.', null, v_alert),
    (p_org, 'sba_loan', 'Placeholder Partner', 'SBA loan',
     'Cheapest long-term capital, but slow — best started well before you need it.',
     5000000, 50000000, 45, 'Typically prime + 2.25–4.75%.', null, v_alert);

  -- ── A saved scenario (toggled off) ─────────────────────────────────────────
  insert into scenarios (organization_id, name, description, is_enabled)
  values (p_org, 'Blue Bottle pays 30 days late',
    'What happens to the low point if our biggest overdue invoice slips another month.',
    false)
  returning id into v_scenario;

  insert into scenario_items (scenario_id, organization_id, item_type, name, amount_cents,
    shift_days, invoice_id, start_date)
  values (v_scenario, p_org, 'delayed_receivable', 'Invoice #1042 — Blue Bottle Distribution',
    1850000, 30, v_inv_bluebottle, v_today - 32);

  -- ── Notification feed ──────────────────────────────────────────────────────
  insert into notifications (organization_id, notif_type, title, body, link, created_at)
  values
    (p_org, 'invoice_overdue', 'Invoice #1042 is 32 days overdue',
     'Blue Bottle Distribution owes $18,500.00. A chase sequence can start today.',
     '/invoices', now() - interval '2 hours'),
    (p_org, 'reconciliation_ready', 'Last month''s MCA reconciliation is ready',
     'You paid Rapid Advance Funding more than 12% of actual receipts. Review the draft refund request.',
     '/advances', now() - interval '1 day'),
    (p_org, 'mca_debit', 'Weekly debit detected: $2,875.00',
     'Rapid Advance Funding ACH matched to your active position.',
     '/advances', now() - interval '2 days'),
    (p_org, 'forecast_updated', 'Forecast updated',
     'Projected low of $18,360 in ' || v_low_day || ' days — below your $25,000 buffer.',
     '/forecast', now() - interval '3 days');
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Clearing demo data (used when real integrations connect; Phase 4+ calls this
-- after user confirmation)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.clear_demo_data(p_org uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  delete from mca_payments        where organization_id = p_org and is_demo;
  delete from reconciliations     where organization_id = p_org and is_demo;
  delete from mca_positions       where organization_id = p_org and is_demo;
  delete from bank_transactions   where organization_id = p_org and is_demo;
  delete from bank_accounts       where organization_id = p_org and is_demo;
  delete from heron_summaries     where organization_id = p_org and is_demo;
  delete from invoices            where organization_id = p_org and is_demo;
  delete from bills               where organization_id = p_org and is_demo;
  -- demo-era derived rows
  delete from forecasts           where organization_id = p_org and params ->> 'demo' = 'true';
  delete from alerts              where organization_id = p_org;
  delete from financing_offers    where organization_id = p_org;
  delete from scenarios           where organization_id = p_org;
  update organizations set demo_mode = false where id = p_org;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed demo data inside org creation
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
  insert into entitlements (organization_id, plan, state, features)
  values (v_org.id, 'demo', 'demo', '{}');

  update profiles set default_organization_id = v_org.id where id = v_user;

  perform private.seed_demo_data(v_org.id);

  insert into audit_log (organization_id, actor_user_id, action, metadata)
  values (v_org.id, v_user, 'organization.created', jsonb_build_object('name', v_org.name));

  return v_org;
end;
$$;
