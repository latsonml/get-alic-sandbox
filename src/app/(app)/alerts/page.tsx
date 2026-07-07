import Link from 'next/link';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { daysFromToday, formatDay } from '@/lib/format';
import { cn, formatCents } from '@/lib/utils';
import { FadeIn } from '@/components/motion/fade-in';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { ThresholdsForm } from './thresholds-form';

export const metadata = { title: 'Alerts' };

interface AlertRow {
  id: string;
  message: string;
  projected_date: string | null;
  projected_balance_cents: number | null;
  fired_at: string;
  resolved_at: string | null;
}

/** Pick the forecast horizon that contains this alert's projected date. */
function horizonFor(projectedDate: string | null): number {
  if (!projectedDate) return 90;
  const days = daysFromToday(projectedDate);
  if (days <= 30) return 30;
  if (days <= 90) return 90;
  return 180;
}

/** "Balance below $25,000 — projected Jun 2" from the stored message. */
function historySummary(a: AlertRow): string {
  const below = a.message.match(/below \$[\d,]+/)?.[0];
  let base: string;
  if (below) {
    base = `Balance ${below}`;
  } else if (/go negative/i.test(a.message)) {
    base = 'Balance projected to go negative';
  } else {
    base = a.message.replace(/\s*—.*$/, '');
  }
  return a.projected_date ? `${base} — projected ${formatDay(a.projected_date)}` : base;
}

function ActiveAlertCard({ alert }: { alert: AlertRow }) {
  const meta: { label: string; value: string; money?: boolean }[] = [
    { label: 'Fired', value: formatDay(alert.fired_at) },
  ];
  if (alert.projected_date) {
    meta.push({ label: 'Projected for', value: formatDay(alert.projected_date) });
  }
  if (alert.projected_balance_cents != null) {
    meta.push({
      label: 'Projected balance',
      value: formatCents(alert.projected_balance_cents, { showCents: false }),
      money: true,
    });
  }

  return (
    <div className="rounded-2xl border border-stroke bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          <p className="text-base font-medium leading-snug">{alert.message}</p>
        </div>
        <Badge variant="warning" className="shrink-0">
          Active
        </Badge>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-3">
        {meta.map((m) => (
          <div key={m.label}>
            <dt className="text-xs text-ink-muted">{m.label}</dt>
            <dd className={cn('mt-0.5 text-sm', m.money && 'money')}>{m.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-stroke/70 pt-4">
        <Link
          href={`/forecast?horizon=${horizonFor(alert.projected_date)}`}
          className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }))}
        >
          View forecast
        </Link>
        <Link
          href="/financing"
          className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }))}
        >
          Compare financing options
        </Link>
      </div>
    </div>
  );
}

export default async function AlertsPage() {
  const { org, role } = await getOrgContext();
  const supabase = await createClient();

  const [{ data: alerts }, { data: settings }] = await Promise.all([
    supabase
      .from('alerts')
      .select('*')
      .eq('organization_id', org.id)
      .order('fired_at', { ascending: false })
      .limit(20),
    supabase
      .from('alert_settings')
      .select('min_balance_cents, min_runway_days, advance_warning_days, channels, enabled')
      .eq('organization_id', org.id)
      .maybeSingle(),
  ]);

  const active = ((alerts ?? []) as AlertRow[]).filter((a) => !a.resolved_at);
  const resolved = ((alerts ?? []) as AlertRow[]).filter((a) => a.resolved_at);

  return (
    <div>
      <PageHeader
        title="Alerts"
        description="Alic re-runs your forecast every day and warns you the moment a projected balance crosses your thresholds — with time to act."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start">
        <div className="space-y-8">
          <section>
            <h2 className="text-sm font-semibold">Active</h2>
            <div className="mt-3 space-y-4">
              {active.length === 0 ? (
                <div className="flex items-center gap-3 rounded-2xl bg-offwhite p-5">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden />
                  <p className="text-sm text-ink-muted">
                    No active alerts. Alic re-checks your forecast daily.
                  </p>
                </div>
              ) : (
                active.map((a, i) => (
                  <FadeIn key={a.id} index={i}>
                    <ActiveAlertCard alert={a} />
                  </FadeIn>
                ))
              )}
            </div>
          </section>

          <section>
            <h2 className="text-sm font-semibold">History</h2>
            {resolved.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">No resolved alerts yet.</p>
            ) : (
              <ul className="mt-1 divide-y divide-stroke/70">
                {resolved.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                      <p className="truncate text-sm">{historySummary(a)}</p>
                    </div>
                    <p className="shrink-0 text-xs text-ink-muted">
                      Fired {formatDay(a.fired_at)} · Cleared {formatDay(a.resolved_at!)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <FadeIn index={1} className="lg:sticky lg:top-20">
          <ThresholdsForm
            orgId={org.id}
            canEdit={role !== 'member'}
            values={{
              min_balance_cents: settings?.min_balance_cents ?? 2500000,
              min_runway_days: settings?.min_runway_days ?? 30,
              advance_warning_days: settings?.advance_warning_days ?? 14,
              channels: (settings?.channels ?? {}) as { email?: boolean; in_app?: boolean },
              enabled: settings?.enabled ?? true,
            }}
          />
        </FadeIn>
      </div>
    </div>
  );
}
