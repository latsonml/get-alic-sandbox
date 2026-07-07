import Link from 'next/link';
import { TrendingUp } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { daysFromToday, formatDay, formatDayLong } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';
import { FadeIn } from '@/components/motion/fade-in';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { ForecastChart, type ForecastPoint } from '@/components/charts/forecast-chart';
import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/empty-state';
import { ManualItems, type ManualItemRow } from './manual-items';
import { ExportButton } from '@/components/export-button';

export const metadata = { title: 'Forecast' };

const DAY_MS = 86_400_000;
const HORIZONS = [30, 90, 180] as const;

const SOURCE_LABELS: Record<string, string> = {
  invoice: 'Invoice',
  bill: 'Bill',
  recurring: 'Recurring',
  payroll: 'Payroll',
  manual: 'Manual',
};

export default async function ForecastPage({
  searchParams,
}: {
  searchParams: Promise<{ horizon?: string }>;
}) {
  const { org } = await getOrgContext();
  const params = await searchParams;
  const horizon = HORIZONS.includes(Number(params.horizon) as (typeof HORIZONS)[number])
    ? Number(params.horizon)
    : 90;

  const supabase = await createClient();
  const since = new Date(Date.now() - 31 * DAY_MS).toISOString().slice(0, 10);

  const [{ data: accounts }, { data: forecast }, { data: manualItems }, { data: recentTxns }] =
    await Promise.all([
      supabase
        .from('bank_accounts')
        .select('current_balance_cents')
        .eq('organization_id', org.id)
        .eq('is_active', true),
      supabase
        .from('forecasts')
        .select(
          'id, horizon_days, base_balance_cents, generated_at, params, forecast_lines(line_date, projected_balance_cents), forecast_events(event_date, amount_cents, source, description)',
        )
        .eq('organization_id', org.id)
        .eq('is_current', true)
        .order('generated_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('manual_forecast_items')
        .select('id, name, amount_cents, item_date, recurrence, end_date')
        .eq('organization_id', org.id)
        .order('item_date'),
      supabase
        .from('bank_transactions')
        .select('txn_date, amount_cents')
        .eq('organization_id', org.id)
        .eq('removed', false)
        .gte('txn_date', since),
    ]);

  if (!forecast) {
    return (
      <EmptyState
        icon={TrendingUp}
        title="No forecast yet"
        body="Connect a bank account and Alic projects your daily balance up to 180 days out — invoices, bills, and recurring costs included."
        ctaLabel="Connect accounts"
        ctaHref="/accounts"
      />
    );
  }

  const currentCents = (accounts ?? []).reduce((s, a) => s + (a.current_balance_cents ?? 0), 0);
  const bufferCents =
    Number((forecast.params as Record<string, unknown>)?.buffer_cents) || 2500000;

  // forecast series, sliced to the selected horizon
  const todayIso = new Date().toISOString().slice(0, 10);
  const endIso = new Date(Date.now() + horizon * DAY_MS).toISOString().slice(0, 10);
  const futurePoints: ForecastPoint[] = (forecast.forecast_lines ?? [])
    .filter((l) => l.line_date <= endIso)
    .sort((a, b) => a.line_date.localeCompare(b.line_date))
    .map((l) => ({ date: l.line_date, balance: l.projected_balance_cents ?? 0 }));

  // actual series: last 30 days reconstructed backward from the live total
  const nets = new Map<string, number>();
  for (const t of recentTxns ?? []) {
    nets.set(t.txn_date, (nets.get(t.txn_date) ?? 0) + t.amount_cents);
  }
  const actualPoints: ForecastPoint[] = [];
  let bal = currentCents;
  for (let i = 0; i < 30; i++) {
    const d = new Date(Date.now() - i * DAY_MS).toISOString().slice(0, 10);
    actualPoints.push({ date: d, actual: bal });
    bal -= nets.get(d) ?? 0;
  }
  actualPoints.reverse();
  // stitch: today carries both values so the lines meet
  const chartData: ForecastPoint[] = [
    ...actualPoints.slice(0, -1),
    { date: todayIso, actual: currentCents, balance: currentCents },
    ...futurePoints,
  ];

  const lowest = futurePoints.reduce(
    (min, p) => ((p.balance ?? 0) < (min.balance ?? 0) ? p : min),
    futurePoints[0] ?? { date: todayIso, balance: currentCents },
  );
  const firstBreachPoint = futurePoints.find((p) => (p.balance ?? 0) < bufferCents);
  const daysToShortfall = firstBreachPoint ? daysFromToday(firstBreachPoint.date) : null;

  const upcomingEvents = (forecast.forecast_events ?? [])
    .filter((e) => e.event_date <= endIso)
    .sort((a, b) => a.event_date.localeCompare(b.event_date))
    .slice(0, 12);

  const stats: {
    label: string;
    cents?: number;
    value?: string;
    tone?: string;
    sub?: string;
  }[] = [
    { label: 'Current balance', cents: currentCents },
    {
      label: 'Lowest projected',
      cents: lowest.balance,
      tone: (lowest.balance ?? 0) < bufferCents ? 'text-danger' : '',
      sub: `on ${formatDayLong(lowest.date)}`,
    },
    {
      label: 'Days to shortfall',
      value: daysToShortfall === null ? '—' : String(daysToShortfall),
      tone: daysToShortfall === null ? '' : 'text-danger',
      sub: daysToShortfall === null ? 'stays above buffer' : 'first day below buffer',
    },
    { label: 'Minimum buffer', cents: bufferCents, sub: 'set in Alerts' },
  ];

  return (
    <div>
      <PageHeader
        title="Forecast"
        description="Daily projected balance from live balances, open invoices (shifted by each customer's payment history), bills, detected recurring activity, and your manual items."
        action={
          <div className="flex items-center gap-2">
          <ExportButton kind="forecast" />
          <div className="inline-flex rounded-full border border-stroke bg-white p-1">
            {HORIZONS.map((h) => (
              <Link
                key={h}
                href={`/forecast?horizon=${h}`}
                className={cn(
                  'rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
                  h === horizon ? 'bg-brand-soft/60 text-ink' : 'text-ink-muted hover:text-ink',
                )}
              >
                {h}d
              </Link>
            ))}
          </div>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s, i) => (
          <FadeIn key={s.label} index={i} className="h-full">
            <div className="h-full rounded-2xl border border-stroke bg-white p-5">
              <p className="text-xs text-ink-muted">{s.label}</p>
              {s.cents !== undefined ? (
                <AnimatedMoney
                  cents={s.cents}
                  showCents={false}
                  className={cn('mt-1 block text-2xl font-semibold tracking-tight', s.tone)}
                />
              ) : (
                <p className={cn('money mt-1 text-2xl font-semibold tracking-tight', s.tone)}>
                  {s.value}
                </p>
              )}
              {s.sub && <p className="mt-0.5 text-xs text-ink-muted">{s.sub}</p>}
            </div>
          </FadeIn>
        ))}
      </div>

      <FadeIn index={4}>
        <div className="mt-6 rounded-2xl border border-stroke bg-white p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Actual vs. projected</h2>
            <p className="text-xs text-ink-muted">
              Gray = last 30 days actual · teal = projection · dashed ={' '}
              {formatCents(bufferCents, { showCents: false })} buffer
            </p>
          </div>
          <ForecastChart data={chartData} bufferCents={bufferCents} />
        </div>
      </FadeIn>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <FadeIn index={5}>
          <div className="rounded-2xl border border-stroke bg-white p-6">
            <h2 className="text-sm font-semibold">What moves the line</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Every projection is explainable — these are the next cash events in the model.
            </p>
            <ul className="mt-4 divide-y divide-stroke/70">
              {upcomingEvents.length === 0 && (
                <li className="py-4 text-sm text-ink-muted">
                  No modeled events in this horizon.
                </li>
              )}
              {upcomingEvents.map((e, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-14 shrink-0 text-xs text-ink-muted">{formatDay(e.event_date)}</span>
                    <span className="rounded-full bg-offwhite px-2 py-0.5 text-xs text-ink-muted">
                      {SOURCE_LABELS[e.source] ?? e.source}
                    </span>
                    <span className="truncate">{e.description}</span>
                  </div>
                  <span
                    className={cn(
                      'money shrink-0 font-medium',
                      e.amount_cents > 0 ? '' : 'text-ink-muted',
                    )}
                  >
                    {e.amount_cents > 0 ? '+' : ''}
                    {formatCents(e.amount_cents, { showCents: false })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </FadeIn>

        <FadeIn index={6}>
          <ManualItems orgId={org.id} items={(manualItems ?? []) as ManualItemRow[]} />
        </FadeIn>
      </div>
    </div>
  );
}
