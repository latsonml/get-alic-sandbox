import { getOrgContext } from '@/lib/data/context';
import { PLANS, PLAN_ORDER } from '../../../../supabase/functions/_shared/plans.ts';
import { PageHeader } from '@/components/page-header';
import { PlanCards } from './plan-cards';

export const metadata = { title: 'Plans' };

export default async function UpgradePage() {
  const { org, user, entitlements } = await getOrgContext();

  return (
    <div>
      <PageHeader
        title="Connect your real accounts"
        description="Live integrations — Plaid, QuickBooks, Heron — carry real per-account costs, so they unlock with a paid plan. No free trial, no surprises: you've already seen the whole product in Demo Mode."
      />

      <PlanCards
        plans={PLAN_ORDER.map((id) => ({
          id,
          name: PLANS[id].name,
          tagline: PLANS[id].tagline,
          monthlyPriceCents: PLANS[id].monthlyPriceCents,
          annualPriceCents: PLANS[id].annualPriceCents,
          highlights: PLANS[id].highlights,
        }))}
        currentPlan={entitlements.plan}
        orgId={org.id}
        email={user.email}
      />

      <p className="mt-8 text-center text-xs text-ink-muted">
        Checkout is handled securely by Stripe. Your access updates automatically within moments of
        payment — then head to Settings to connect your accounts.
      </p>
    </div>
  );
}
