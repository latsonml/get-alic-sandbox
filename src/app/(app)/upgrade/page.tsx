import { getOrgContext } from '@/lib/data/context';
import {
  FREE_PLAN_DISPLAY,
  PLANS,
  PLAN_ORDER,
} from '../../../../supabase/functions/_shared/plans.ts';
import { PageHeader } from '@/components/page-header';
import { PlanCards } from './plan-cards';

export const metadata = { title: 'Plans' };

export default async function UpgradePage() {
  const { org, user, entitlements } = await getOrgContext();

  return (
    <div>
      <PageHeader
        title="Collect faster with automated chasing"
        description="Forecasting and your live receivables are free. Upgrade to unlock A/R chase sequences, scenario modeling, and MCA reconciliation — cancel anytime."
      />

      <PlanCards
        freePlan={FREE_PLAN_DISPLAY}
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
        payment.
      </p>
    </div>
  );
}
