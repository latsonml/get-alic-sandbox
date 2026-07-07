import Link from 'next/link';
import { Banknote, Plus } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getOrgContext } from '@/lib/data/context';
import { canAddMcaPosition } from '@/lib/entitlements';
import { effectiveAprEquivalent } from '@/lib/finance';
import { formatDayLong } from '@/lib/format';
import { formatCents, cn } from '@/lib/utils';
import { FadeIn } from '@/components/motion/fade-in';
import { AnimatedMoney } from '@/components/motion/animated-money';
import { ProgressRing } from '@/components/motion/progress-ring';
import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/empty-state';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { ExportButton } from '@/components/export-button';

export const metadata = { title: 'Advances' };

export default async function AdvancesPage() {
  const { org, entitlements } = await getOrgContext();
  const supabase = await createClient();

  const [{ data: positions }, { data: payments }, { data: recons }] = await Promise.all([
    supabase
      .from('mca_positions')
      .select('id, funder_name, funded_amount_cents, payback_amount_cents, payment_amount_cents, payment_frequency, funded_date, status, is_demo, reconciliation_clause_found')
      .eq('organization_id', org.id)
      .neq('status', 'archived')
      .order('created_at'),
    supabase.from('mca_payments').select('position_id, amount_cents').eq('organization_id', org.id).eq('confirmed', true),
    supabase.from('reconciliations').select('position_id, status, variance_cents, refunded_amount_cents').eq('organization_id', org.id),
  ]);

  const gate = canAddMcaPosition(entitlements, (positions ?? []).length);

  if (!positions?.length) {
    return (
      <div>
        <PageHeader
          title="Advances"
          description="Upload an MCA contract — Alic extracts the terms, detects the debits in your bank feed, and reconciles what you actually owed against what the funder took."
        />
        <EmptyState
          icon={Banknote}
          title="No advances on file"
          body="Most merchants overpay their MCAs when revenue dips. Alic finds the overpayment every month and drafts the refund request — citing the contract's own reconciliation clause."
          ctaLabel={gate.allowed ? 'Upload a contract' : 'See plans'}
          ctaHref={gate.allowed ? '/advances/new' : '/upgrade'}
        />
      </div>
    );
  }

  const paidByPosition = new Map<string, number>();
  for (const p of payments ?? []) {
    paidByPosition.set(p.position_id, (paidByPosition.get(p.position_id) ?? 0) + p.amount_cents);
  }
  const recoveries = (recons ?? [])
    .filter((r) => r.status === 'refunded')
    .reduce((s, r) => s + (r.refunded_amount_cents ?? 0), 0);
  const openVariance = (recons ?? [])
    .filter((r) => r.status === 'draft' && r.variance_cents > 0)
    .reduce((s, r) => s + r.variance_cents, 0);

  return (
    <div>
      <PageHeader
        title="Advances"
        description="Every position tracked against its contract, with monthly reconciliations that recover what you overpaid."
        action={
          <div className="flex items-center gap-2">
          <ExportButton kind="reconciliations" />
          {gate.allowed ? (
            <Link href="/advances/new" className={cn(buttonVariants({ variant: 'brand', size: 'md' }))}>
              <Plus className="h-4 w-4" /> Add advance
            </Link>
          ) : (
            <Link href="/upgrade" className={cn(buttonVariants({ variant: 'secondary', size: 'md' }))}>
              {gate.reason === 'limit_reached'
                ? 'Position limit reached — upgrade'
                : 'Unlock reconciliation'}
            </Link>
          )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:max-w-md">
        <FadeIn index={0}>
          <div className="rounded-2xl border border-stroke bg-white p-5">
            <p className="text-xs text-ink-muted">Recovered to date</p>
            <AnimatedMoney cents={recoveries} className="mt-1 block text-2xl font-semibold tracking-tight" />
          </div>
        </FadeIn>
        <FadeIn index={1}>
          <div className="rounded-2xl border border-stroke bg-white p-5">
            <p className="text-xs text-ink-muted">Open overpayment</p>
            <AnimatedMoney
              cents={openVariance}
              className={cn('mt-1 block text-2xl font-semibold tracking-tight', openVariance > 0 && 'text-danger')}
            />
            <p className="mt-0.5 text-xs text-ink-muted">awaiting refund requests</p>
          </div>
        </FadeIn>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {positions.map((p, i) => {
          const paid = paidByPosition.get(p.id) ?? 0;
          const periodsPerYear = p.payment_frequency === 'daily' ? 260 : 52;
          const totalPayments = p.payment_amount_cents
            ? Math.round(p.payback_amount_cents / p.payment_amount_cents)
            : 0;
          const apr = effectiveAprEquivalent(
            p.funded_amount_cents,
            p.payment_amount_cents ?? 0,
            totalPayments,
            periodsPerYear,
          );
          const positionRecons = (recons ?? []).filter((r) => r.position_id === p.id);
          const draft = positionRecons.find((r) => r.status === 'draft' && r.variance_cents > 0);

          return (
            <FadeIn key={p.id} index={i + 2}>
              <Link
                href={`/advances/${p.id}`}
                className="block rounded-2xl border border-stroke bg-white p-6 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-ink/[0.04]"
              >
                <div className="flex items-center gap-5">
                  <ProgressRing fraction={p.payback_amount_cents > 0 ? paid / p.payback_amount_cents : 0} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold">{p.funder_name}</p>
                      {p.is_demo && <Badge variant="demo">Demo</Badge>}
                      {p.reconciliation_clause_found === false && (
                        <Badge variant="warning">No reconciliation right</Badge>
                      )}
                    </div>
                    <p className="money mt-1 text-xs text-ink-muted">
                      {formatCents(paid, { showCents: false })} of{' '}
                      {formatCents(p.payback_amount_cents, { showCents: false })} repaid · funded{' '}
                      {formatDayLong(p.funded_date)}
                    </p>
                    <div className="mt-2 flex items-center gap-4">
                      <span className="money text-sm font-semibold text-danger">
                        {apr !== null ? `~${Math.round(apr * 100)}% APR eq.` : ''}
                      </span>
                      {draft && (
                        <span className="money rounded-full bg-brand-soft/50 px-2.5 py-0.5 text-xs font-medium">
                          Overpaid {formatCents(draft.variance_cents)} — review
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            </FadeIn>
          );
        })}
      </div>
    </div>
  );
}
