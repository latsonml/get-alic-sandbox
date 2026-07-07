/**
 * Forecast recompute: loads engine inputs from the database, runs the pure
 * engine, and persists the result (daily lines + explainable events).
 * Called after every transaction sync, from the manual recompute route, and
 * by the daily scheduled job. Node + Deno.
 */

import {
  avgDaysLate,
  buildForecast,
  detectRecurring,
  type EngineBill,
  type EngineInvoice,
  type ForecastInput,
  type HistoryTxn,
  type ManualItem,
} from './forecast-engine.ts';

// deno-lint-ignore-file no-explicit-any
type SupabaseAdmin = any;

export const FORECAST_HORIZON_DAYS = 180; // one stored horizon; UI slices 30/90/180

export interface RecomputeResult {
  forecastId: string;
  baseBalanceCents: number;
  lowestCents: number;
  lowestDate: string;
  eventCount: number;
}

export async function loadForecastInput(
  admin: SupabaseAdmin,
  orgId: string,
  today: string,
): Promise<ForecastInput> {
  const historyStart = new Date(`${today}T00:00:00Z`);
  historyStart.setUTCDate(historyStart.getUTCDate() - 200);
  const historyStartIso = historyStart.toISOString().slice(0, 10);

  const [
    { data: accounts },
    { data: openInvoices },
    { data: paidInvoices },
    { data: openBills },
    { data: txns },
    { data: manualItems },
  ] = await Promise.all([
    admin
      .from('bank_accounts')
      .select('current_balance_cents')
      .eq('organization_id', orgId)
      .eq('is_active', true),
    admin
      .from('invoices')
      .select('id, customer_ref, customer_name, due_date, balance_cents')
      .eq('organization_id', orgId)
      .in('status', ['open', 'partially_paid'])
      .gt('balance_cents', 0),
    admin
      .from('invoices')
      .select('customer_ref, due_date, paid_at')
      .eq('organization_id', orgId)
      .eq('status', 'paid')
      .not('paid_at', 'is', null)
      .not('due_date', 'is', null),
    admin
      .from('bills')
      .select('id, vendor_name, due_date, planned_payment_date, balance_cents')
      .eq('organization_id', orgId)
      .in('status', ['open', 'partially_paid'])
      .gt('balance_cents', 0),
    admin
      .from('bank_transactions')
      .select('txn_date, amount_cents, heron_merchant, heron_category, heron_recurring_group')
      .eq('organization_id', orgId)
      .eq('removed', false)
      .eq('pending', false)
      .gte('txn_date', historyStartIso),
    admin
      .from('manual_forecast_items')
      .select('id, name, amount_cents, item_date, recurrence, end_date')
      .eq('organization_id', orgId),
  ]);

  const baseBalanceCents = (accounts ?? []).reduce(
    (s: number, a: { current_balance_cents: number | null }) => s + (a.current_balance_cents ?? 0),
    0,
  );

  // avg days-late per customer from paid history
  const historyByCustomer = new Map<string, { dueDate: string; paidDate: string }[]>();
  for (const inv of paidInvoices ?? []) {
    if (!inv.customer_ref) continue;
    const list = historyByCustomer.get(inv.customer_ref) ?? [];
    list.push({ dueDate: inv.due_date, paidDate: inv.paid_at.slice(0, 10) });
    historyByCustomer.set(inv.customer_ref, list);
  }
  const customerLateness: Record<string, number> = {};
  for (const [ref, history] of historyByCustomer) {
    customerLateness[ref] = avgDaysLate(history);
  }

  const invoices: EngineInvoice[] = (openInvoices ?? []).map((i: Record<string, string | number>) => ({
    id: i.id as string,
    customerRef: (i.customer_ref as string) ?? null,
    customerName: i.customer_name as string,
    dueDate: i.due_date as string,
    balanceCents: i.balance_cents as number,
  }));

  const bills: EngineBill[] = (openBills ?? []).map((b: Record<string, string | number>) => ({
    id: b.id as string,
    vendorName: b.vendor_name as string,
    dueDate: (b.due_date as string) ?? null,
    plannedPaymentDate: (b.planned_payment_date as string) ?? null,
    balanceCents: b.balance_cents as number,
  }));

  const history: HistoryTxn[] = (txns ?? []).map((t: Record<string, string | number | null>) => ({
    date: t.txn_date as string,
    amountCents: t.amount_cents as number,
    merchant: t.heron_merchant as string | null,
    category: t.heron_category as string | null,
    recurringGroup: t.heron_recurring_group as string | null,
  }));

  const manual: ManualItem[] = (manualItems ?? []).map((m: Record<string, string | number | null>) => ({
    id: m.id as string,
    name: m.name as string,
    amountCents: m.amount_cents as number,
    itemDate: m.item_date as string,
    recurrence: (m.recurrence as ManualItem['recurrence']) ?? 'none',
    endDate: (m.end_date as string) ?? null,
  }));

  return {
    today,
    horizonDays: FORECAST_HORIZON_DAYS,
    baseBalanceCents,
    invoices,
    customerLateness,
    bills,
    recurring: detectRecurring(history, today),
    manual,
  };
}

export async function recomputeForecast(
  admin: SupabaseAdmin,
  orgId: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<RecomputeResult> {
  const input = await loadForecastInput(admin, orgId, today);
  const { events, days, lowest } = buildForecast(input);

  const { data: settings } = await admin
    .from('alert_settings')
    .select('min_balance_cents')
    .eq('organization_id', orgId)
    .maybeSingle();

  await admin
    .from('forecasts')
    .update({ is_current: false })
    .eq('organization_id', orgId)
    .eq('is_current', true);

  const { data: forecast, error: fcError } = await admin
    .from('forecasts')
    .insert({
      organization_id: orgId,
      horizon_days: input.horizonDays,
      base_balance_cents: input.baseBalanceCents,
      is_current: true,
      params: {
        buffer_cents: settings?.min_balance_cents ?? 2500000,
        engine: 'v1',
        today,
        recurring_items: input.recurring.length,
      },
    })
    .select('id')
    .single();
  if (fcError || !forecast) throw new Error(`forecast insert: ${fcError?.message}`);

  const lineRows = days.map((d) => ({
    forecast_id: forecast.id,
    organization_id: orgId,
    line_date: d.date,
    amount_cents: d.netCents,
    source: 'manual', // aggregate daily row; event detail lives in forecast_events
    description: null,
    projected_balance_cents: d.projectedBalanceCents,
  }));
  for (let i = 0; i < lineRows.length; i += 200) {
    const { error } = await admin.from('forecast_lines').insert(lineRows.slice(i, i + 200));
    if (error) throw new Error(`forecast lines: ${error.message}`);
  }

  const eventRows = events.map((e) => ({
    forecast_id: forecast.id,
    organization_id: orgId,
    event_date: e.date,
    amount_cents: e.amountCents,
    source: e.source,
    source_id: e.sourceId,
    description: e.description,
  }));
  for (let i = 0; i < eventRows.length; i += 200) {
    const { error } = await admin.from('forecast_events').insert(eventRows.slice(i, i + 200));
    if (error) throw new Error(`forecast events: ${error.message}`);
  }

  // keep the table lean: drop superseded forecasts older than the last 5
  const { data: old } = await admin
    .from('forecasts')
    .select('id')
    .eq('organization_id', orgId)
    .eq('is_current', false)
    .order('generated_at', { ascending: false })
    .range(5, 50);
  if (old?.length) {
    await admin
      .from('forecasts')
      .delete()
      .in('id', old.map((o: { id: string }) => o.id));
  }

  return {
    forecastId: forecast.id,
    baseBalanceCents: input.baseBalanceCents,
    lowestCents: lowest.projectedBalanceCents,
    lowestDate: lowest.date,
    eventCount: events.length,
  };
}
