import { SlidersHorizontal } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import type { ForecastEvent } from '../../../../supabase/functions/_shared/forecast-engine.ts';
import type { ScenarioItem } from '../../../../supabase/functions/_shared/scenario-engine.ts';
import { formatCents } from '@/lib/utils';
import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/empty-state';
import { ScenarioWorkbench, type WorkbenchScenario } from './workbench';

export const metadata = { title: 'Scenarios' };

export default async function ScenariosPage() {
  const { org, entitlements } = await getOrgContext();

  if (!entitlements.scenarios) {
    return (
      <EmptyState
        icon={SlidersHorizontal}
        title="Scenario modeling is a Pro feature"
        body="Stress-test hiring, late payers, financing draws, and cost cuts as toggleable what-ifs layered over your real forecast — before you commit to anything."
        ctaLabel="See plans"
        ctaHref="/upgrade"
      />
    );
  }

  const supabase = await createClient();
  const [{ data: forecast }, { data: scenarios }, { data: openInvoices }] = await Promise.all([
    supabase
      .from('forecasts')
      .select('id, base_balance_cents, horizon_days, params, forecast_events(event_date, amount_cents, source, source_id, description)')
      .eq('organization_id', org.id)
      .eq('is_current', true)
      .order('generated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('scenarios')
      .select('id, name, description, is_enabled, scenario_items(id, item_type, name, amount_cents, start_date, end_date, shift_days, recurrence, invoice_id, params)')
      .eq('organization_id', org.id)
      .order('created_at'),
    supabase
      .from('invoices')
      .select('id, doc_number, customer_name, balance_cents')
      .eq('organization_id', org.id)
      .in('status', ['open', 'partially_paid'])
      .order('balance_cents', { ascending: false })
      .limit(50),
  ]);

  if (!forecast) {
    return (
      <EmptyState
        icon={SlidersHorizontal}
        title="Scenarios need a forecast first"
        body="Connect a bank account so Alic can build your baseline — then layer what-ifs on top of it."
        ctaLabel="Connect accounts"
        ctaHref="/accounts"
      />
    );
  }

  const bufferCents = Number((forecast.params as Record<string, unknown>)?.buffer_cents) || 2500000;
  const baselineEvents: ForecastEvent[] = (forecast.forecast_events ?? []).map((e) => ({
    date: e.event_date,
    amountCents: e.amount_cents,
    source: e.source,
    sourceId: e.source_id,
    description: e.description ?? '',
  }));

  const workbenchScenarios: WorkbenchScenario[] = (scenarios ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    is_enabled: s.is_enabled,
    items: (s.scenario_items ?? []).map(
      (it): ScenarioItem => ({
        id: it.id,
        itemType: it.item_type,
        name: it.name,
        amountCents: it.amount_cents,
        startDate: it.start_date,
        endDate: it.end_date,
        shiftDays: it.shift_days,
        recurrence: (it.recurrence ?? 'none') as ScenarioItem['recurrence'],
        invoiceId: it.invoice_id,
        params: (it.params ?? {}) as Record<string, unknown>,
      }),
    ),
  }));

  return (
    <div>
      <PageHeader
        title="Scenarios"
        description="Toggle what-ifs over your baseline and the forecast redraws instantly — the lowest point, the delta, and how far the shortfall moves."
      />
      <ScenarioWorkbench
        orgId={org.id}
        today={new Date().toISOString().slice(0, 10)}
        horizonDays={90}
        baseBalanceCents={forecast.base_balance_cents}
        bufferCents={bufferCents}
        baselineEvents={baselineEvents}
        scenarios={workbenchScenarios}
        invoices={(openInvoices ?? []).map((i) => ({
          id: i.id,
          label: `#${i.doc_number} — ${i.customer_name} (${formatCents(i.balance_cents, { showCents: false })})`,
        }))}
      />
    </div>
  );
}
