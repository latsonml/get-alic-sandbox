import { createAdminClient } from '@/lib/supabase/admin';
import {
  resolveEntitlements,
  entitlementsToRow,
  type Entitlements,
  type SubscriptionState,
  type PlanId,
  type SubscriptionStatus,
} from './index';

interface SubscriptionRow {
  plan: PlanId | null;
  status: SubscriptionStatus | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  payment_failed_at: string | null;
  grace_period_ends_at: string | null;
}

function toSubscriptionState(row: SubscriptionRow | null): SubscriptionState | null {
  if (!row) return null;
  return {
    plan: row.plan,
    status: row.status,
    currentPeriodEnd: row.current_period_end,
    cancelAtPeriodEnd: row.cancel_at_period_end,
    paymentFailedAt: row.payment_failed_at,
    gracePeriodEndsAt: row.grace_period_ends_at,
  };
}

/**
 * The single server-side entry point for entitlements.
 *
 * Resolves from the subscriptions table (source of truth for billing state)
 * and persists the result to the entitlements table so clients and Realtime
 * subscribers always see the same resolved object. Called by every gated
 * server path and recomputed by the Stripe webhook on any billing change.
 */
export async function getEntitlements(orgId: string): Promise<Entitlements> {
  const admin = createAdminClient();

  const [{ data: sub }, { data: persisted }] = await Promise.all([
    admin
      .from('subscriptions')
      .select(
        'plan, status, current_period_end, cancel_at_period_end, payment_failed_at, grace_period_ends_at',
      )
      .eq('organization_id', orgId)
      .maybeSingle(),
    admin
      .from('entitlements')
      .select('plan, state, features')
      .eq('organization_id', orgId)
      .maybeSingle(),
  ]);

  const resolved = resolveEntitlements(toSubscriptionState(sub as SubscriptionRow | null));
  const row = entitlementsToRow(resolved);

  const changed =
    !persisted ||
    persisted.plan !== row.plan ||
    persisted.state !== row.state ||
    JSON.stringify(persisted.features) !== JSON.stringify(row.features);

  if (changed) {
    await admin.from('entitlements').upsert(
      {
        organization_id: orgId,
        plan: row.plan,
        state: row.state,
        features: row.features,
        computed_at: new Date().toISOString(),
      },
      { onConflict: 'organization_id' },
    );
  }

  return resolved;
}
