import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { daysFromToday } from '@/lib/format';
import { FadeIn } from '@/components/motion/fade-in';
import { SetupPill } from '@/components/dashboard/setup-pill';
import { KpiStrip } from '@/components/dashboard/kpi-strip';
import { CashChartCard, type TimelinePoint } from '@/components/dashboard/cash-chart-card';
import { ReceivablesCard } from '@/components/dashboard/receivables-card';
import { AdvancesCard } from '@/components/dashboard/advances-card';
import { ActivityCard } from '@/components/dashboard/activity-card';
import { EmptyState } from '@/components/empty-state';
import { Landmark } from 'lucide-react';

const DAY_MS = 86_400_000;

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Reconstruct a 30-day balance history by walking daily nets back from now. */
function buildActuals(
  totalCents: number,
  txns: { txn_date: string; amount_cents: number }[],
): { date: string; balance: number }[] {
  const nets = new Map<string, number>();
  for (const t of txns) {
    nets.set(t.txn_date, (nets.get(t.txn_date) ?? 0) + t.amount_cents);
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const points: { date: string; balance: number }[] = [];
  let balance = totalCents;
  for (let i = 0; i < 30; i++) {
    const d = new Date(today.getTime() - i * DAY_MS);
    const key = isoDate(d);
    points.push({ date: key, balance });
    balance -= nets.get(key) ?? 0;
  }
  return points.reverse();
}

function nextMonday(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const shift = (1 + 7 - d.getDay()) % 7 || 7;
  return isoDate(new Date(d.getTime() + shift * DAY_MS));
}

export default async function DashboardPage() {
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();
  const since = isoDate(new Date(Date.now() - 31 * DAY_MS));

  const [
    { data: accounts },
    { data: recentTxns },
    { data: forecast },
    { data: invoices },
    { data: position },
    { data: payments },
    { data: recons },
    { data: alert },
    { data: notifications },
  ] = await Promise.all([
    supabase
      .from('bank_accounts')
      .select('id, name, mask, account_subtype, current_balance_cents')
      .eq('organization_id', org.id)
      .eq('is_active', true)
      .order('current_balance_cents', { ascending: false }),
    supabase
      .from('bank_transactions')
      .select('txn_date, amount_cents')
      .eq('organization_id', org.id)
      .gte('txn_date', since),
    supabase
      .from('forecasts')
      .select('id, base_balance_cents, params, forecast_lines(line_date, projected_balance_cents)')
      .eq('organization_id', org.id)
      .eq('is_current', true)
      .order('generated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('invoices')
      .select('doc_number, customer_name, due_date, balance_cents, status')
      .eq('organization_id', org.id)
      .in('status', ['open', 'partially_paid']),
    supabase
      .from('mca_positions')
      .select('id, funder_name, payback_amount_cents, payment_amount_cents, payment_frequency')
      .eq('organization_id', org.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle(),
    supabase.from('mca_payments').select('amount_cents').eq('organization_id', org.id),
    supabase
      .from('reconciliations')
      .select('variance_cents, refunded_amount_cents, status, period_start')
      .eq('organization_id', org.id),
    supabase
      .from('alerts')
      .select('message')
      .eq('organization_id', org.id)
      .is('resolved_at', null)
      .order('fired_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('notifications')
      .select('id, title, body, link, created_at')
      .eq('organization_id', org.id)
      .order('created_at', { ascending: false })
      .limit(6),
  ]);
  // The standalone alert banner was retired — the shortfall now surfaces in the
  // runway KPI card and the chart subtitle. Query kept intact.
  void alert;

  const [{ data: onboarding }, { data: orgIntegrations }, { count: realPositions }] =
    await Promise.all([
      supabase
        .from('onboarding_state')
        .select('answers, completed_at')
        .eq('organization_id', org.id)
        .maybeSingle(),
      supabase
        .from('integrations')
        .select('provider, status')
        .eq('organization_id', org.id)
        .eq('status', 'connected'),
      supabase
        .from('mca_positions')
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', org.id)
        .eq('is_demo', false),
    ]);

  const hasMcas = Boolean(
    (onboarding?.answers as { mcaCount?: number } | null)?.mcaCount,
  );
  const setupSteps = [
    { label: 'Tell us about your business', done: Boolean(onboarding?.completed_at), href: '/dashboard' },
    { label: 'Choose a plan', done: entitlements.plan !== 'demo', href: '/upgrade' },
    {
      label: 'Connect bank accounts',
      done: (orgIntegrations ?? []).some((i) => i.provider === 'plaid'),
      href: '/accounts',
    },
    {
      label: 'Connect QuickBooks',
      done: (orgIntegrations ?? []).some((i) => i.provider === 'quickbooks'),
      href: '/invoices',
    },
    ...(hasMcas
      ? [{ label: 'Upload your MCA contract', done: (realPositions ?? 0) > 0, href: '/advances' }]
      : []),
  ];

  // cash position
  const totalCents = (accounts ?? []).reduce((s, a) => s + (a.current_balance_cents ?? 0), 0);
  const actuals = buildActuals(totalCents, recentTxns ?? []);

  if (!accounts?.length) {
    return (
      <EmptyState
        icon={Landmark}
        title="Connect a bank account to see your cash"
        body="Alic builds your live position and forecast from your real transactions. Connect through Plaid to get started."
        ctaLabel="Get set up"
        ctaHref="/upgrade"
      />
    );
  }

  // forecast summary
  const lines = (forecast?.forecast_lines ?? [])
    .slice()
    .sort((a, b) => a.line_date.localeCompare(b.line_date));
  const bufferCents =
    Number((forecast?.params as Record<string, unknown> | null)?.buffer_cents) || 2500000;
  const points = lines.map((l) => ({ date: l.line_date, balance: l.projected_balance_cents ?? 0 }));
  const todayIso = isoDate(new Date());
  const lowest = points.reduce(
    (min, p) => (p.balance < min.balance ? p : min),
    points[0] ?? { date: todayIso, balance: totalCents },
  );
  const firstBreach = points.find((p) => p.balance < bufferCents);
  const daysToShortfall = firstBreach ? daysFromToday(firstBreach.date) : null;

  // one continuous timeline: solid actuals up to today, dashed projection after
  const timelineMap = new Map<string, TimelinePoint>();
  for (const p of actuals) {
    timelineMap.set(p.date, { date: p.date, actual: p.balance });
  }
  const todayPoint = timelineMap.get(todayIso);
  if (todayPoint) todayPoint.projected = todayPoint.actual;
  for (const p of points) {
    if (p.date <= todayIso) continue;
    const existing = timelineMap.get(p.date);
    timelineMap.set(p.date, { ...(existing ?? { date: p.date }), projected: p.balance });
  }
  const timeline = [...timelineMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  // A/R
  const open = invoices ?? [];
  const overdue = open.filter((i) => i.due_date && i.due_date < todayIso);
  const overdueCents = overdue.reduce((s, i) => s + i.balance_cents, 0);
  const topOverdue = overdue
    .slice()
    .sort((a, b) => b.balance_cents - a.balance_cents)
    .slice(0, 3)
    .map((i) => ({
      name: i.customer_name,
      balanceCents: i.balance_cents,
      daysOverdue: -daysFromToday(i.due_date!),
      docNumber: i.doc_number ?? '—',
    }));

  // MCA
  const paidCents = (payments ?? []).reduce((s, p) => s + p.amount_cents, 0);
  const recoveriesCents = (recons ?? [])
    .filter((r) => r.status === 'refunded')
    .reduce((s, r) => s + (r.refunded_amount_cents ?? 0), 0);

  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="space-y-5">
      <FadeIn index={0}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl tracking-tight">Good {greeting()}</h1>
            <p className="mt-0.5 text-xs text-ink-muted">
              {org.name} · {todayLabel}
            </p>
          </div>
          <SetupPill steps={setupSteps} />
        </div>
      </FadeIn>

      <FadeIn index={1}>
        <KpiStrip
          cashCents={totalCents}
          accountCount={accounts.length}
          daysToShortfall={daysToShortfall}
          bufferCents={bufferCents}
          breachDate={firstBreach?.date ?? null}
          overdueCents={overdueCents}
          overdueCount={overdue.length}
          nextDebitCents={position?.payment_amount_cents ?? null}
          nextDebitDate={position ? nextMonday() : null}
          funderName={position?.funder_name ?? null}
        />
      </FadeIn>

      <FadeIn index={2}>
        <CashChartCard
          points={timeline}
          todayIso={todayIso}
          cashCents={totalCents}
          bufferCents={bufferCents}
          breachDate={firstBreach?.date ?? null}
          breachCents={firstBreach?.balance ?? null}
          lowestCents={lowest.balance}
          lowestDate={lowest.date}
        />
      </FadeIn>

      <div
        className={
          position ? 'grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]' : 'grid grid-cols-1 gap-5'
        }
      >
        <FadeIn index={3}>
          <ReceivablesCard
            overdueCents={overdueCents}
            topOverdue={topOverdue}
            shortfallCents={firstBreach ? bufferCents - lowest.balance : null}
          />
        </FadeIn>

        {position && (
          <FadeIn index={4}>
            <AdvancesCard
              funderName={position.funder_name}
              paidCents={paidCents}
              paybackCents={position.payback_amount_cents}
              recoveriesCents={recoveriesCents}
            />
          </FadeIn>
        )}
      </div>

      <FadeIn index={5}>
        <ActivityCard items={notifications ?? []} />
      </FadeIn>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
