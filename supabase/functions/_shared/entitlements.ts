/**
 * Centralized entitlements — the single source of truth for feature access.
 *
 * Every access decision in Alic (server routes, Edge Functions, scheduled
 * jobs, UI gating) resolves through `resolveEntitlements`. No plan names or
 * limits may be hardcoded anywhere else.
 *
 * This file is pure TypeScript with zero imports so it runs identically in
 * Next.js (Node), Vitest, and Supabase Edge Functions (Deno).
 */

export type PlanId = 'starter' | 'pro' | 'premium';

export type SubscriptionStatus =
  | 'active'
  | 'past_due'
  | 'unpaid'
  | 'canceled'
  | 'incomplete'
  | 'incomplete_expired'
  | 'paused';

/** Shape of the subscription state we persist from Stripe webhooks. */
export interface SubscriptionState {
  plan: PlanId | null;
  status: SubscriptionStatus | null;
  currentPeriodEnd: string | null; // ISO timestamp
  cancelAtPeriodEnd?: boolean;
  paymentFailedAt?: string | null;
  gracePeriodEndsAt?: string | null;
}

/**
 * free     — no paid subscription: forecasting + live integrations available,
 *            A/R chase and the paid modules locked. Sample-vs-live data is a
 *            separate axis (organizations.demo_mode), not a billing state.
 * active   — paid and in good standing
 * grace    — payment failed, inside the grace window: features intact,
 *            dunning banner shown
 * readonly — grace expired: data visible, writes and integrations paused
 */
export type AccessState = 'free' | 'active' | 'grace' | 'readonly';

export interface Entitlements {
  plan: PlanId | 'free';
  state: AccessState;
  /** feature flags */
  forecasting: boolean;
  arChase: boolean;
  apPush: boolean;
  financing: boolean;
  scenarios: boolean;
  mcaReconciliation: boolean;
  /** numeric limits — null means unlimited */
  mcaPositionsLimit: number | null;
  /** live integrations (Plaid/QBO/Heron) — real per-account cost, paid only */
  integrationsEnabled: boolean;
  /** true once dunning grace has expired */
  readOnly: boolean;
}

/** Days of full access after a failed payment before dropping to read-only. */
export const DUNNING_GRACE_DAYS = 14;

/**
 * Plan definitions. THE one place plan → feature mapping lives.
 * Starter: forecasting, A/R chase + A/P push, financing.
 * Pro:     + scenario modeling + MCA reconciliation (2 positions).
 * Premium: + unlimited MCA positions.
 */
const PLAN_FEATURES: Record<PlanId, Omit<Entitlements, 'plan' | 'state' | 'readOnly'>> = {
  starter: {
    forecasting: true,
    arChase: true,
    apPush: true,
    financing: true,
    scenarios: false,
    mcaReconciliation: false,
    mcaPositionsLimit: 0,
    integrationsEnabled: true,
  },
  pro: {
    forecasting: true,
    arChase: true,
    apPush: true,
    financing: true,
    scenarios: true,
    mcaReconciliation: true,
    mcaPositionsLimit: 2,
    integrationsEnabled: true,
  },
  premium: {
    forecasting: true,
    arChase: true,
    apPush: true,
    financing: true,
    scenarios: true,
    mcaReconciliation: true,
    mcaPositionsLimit: null,
    integrationsEnabled: true,
  },
};

/**
 * Free tier: the default, no-subscription plan. Cash flow forecasting is on by
 * default and live integrations (Plaid, QuickBooks, Heron) can be connected for
 * free — so a free user gets a real forecast and can see their outstanding /
 * overdue receivables. A/R chase (and the A/P push, financing, scenarios, and
 * MCA modules) are the paid unlocks, starting at Starter.
 */
export const FREE_ENTITLEMENTS: Entitlements = {
  plan: 'free',
  state: 'free',
  forecasting: true,
  arChase: false,
  apPush: false,
  financing: false,
  scenarios: false,
  mcaReconciliation: false,
  mcaPositionsLimit: 0,
  integrationsEnabled: true,
  readOnly: false,
};

/** Statuses that grant no paid access at all → free entitlements. */
const NO_ACCESS_STATUSES: SubscriptionStatus[] = [
  'canceled',
  'incomplete',
  'incomplete_expired',
  'paused',
];

/**
 * Map raw subscription state → resolved entitlements.
 * Pure and deterministic: `now` is injected so tests and scheduled jobs can
 * evaluate any point in time.
 */
export function resolveEntitlements(
  sub: SubscriptionState | null | undefined,
  now: Date = new Date(),
): Entitlements {
  if (!sub || !sub.plan || !sub.status || NO_ACCESS_STATUSES.includes(sub.status)) {
    return { ...FREE_ENTITLEMENTS };
  }

  const base = PLAN_FEATURES[sub.plan];

  if (sub.status === 'active') {
    return { ...base, plan: sub.plan, state: 'active', readOnly: false };
  }

  // past_due / unpaid → dunning. Full access during grace, then read-only
  // with integrations paused (they carry real per-account cost).
  const graceEnd = graceEndsAt(sub);
  if (graceEnd && now < graceEnd) {
    return { ...base, plan: sub.plan, state: 'grace', readOnly: false };
  }
  return {
    ...base,
    plan: sub.plan,
    state: 'readonly',
    readOnly: true,
    integrationsEnabled: false,
  };
}

/** When dunning grace expires for a subscription in a failed-payment state. */
export function graceEndsAt(sub: SubscriptionState): Date | null {
  if (sub.gracePeriodEndsAt) return new Date(sub.gracePeriodEndsAt);
  if (sub.paymentFailedAt) {
    const d = new Date(sub.paymentFailedAt);
    d.setUTCDate(d.getUTCDate() + DUNNING_GRACE_DAYS);
    return d;
  }
  return null;
}

/**
 * Can this org add one more MCA position? Centralised so route handlers,
 * Edge Functions, and the UI all agree. Hitting the limit is an upgrade
 * prompt, never a hard error — callers use `reason` to render the right one.
 */
export function canAddMcaPosition(
  ent: Entitlements,
  currentPositionCount: number,
): { allowed: boolean; reason?: 'feature_locked' | 'limit_reached' | 'read_only' } {
  if (ent.readOnly) return { allowed: false, reason: 'read_only' };
  if (!ent.mcaReconciliation) return { allowed: false, reason: 'feature_locked' };
  if (ent.mcaPositionsLimit !== null && currentPositionCount >= ent.mcaPositionsLimit) {
    return { allowed: false, reason: 'limit_reached' };
  }
  return { allowed: true };
}

/** Serialize for the entitlements table (features jsonb column). */
export function entitlementsToRow(ent: Entitlements): {
  plan: string;
  state: AccessState;
  features: Record<string, unknown>;
} {
  const { plan, state, ...features } = ent;
  return { plan, state, features };
}

/** Rehydrate from a persisted entitlements row. */
export function entitlementsFromRow(row: {
  plan: string;
  state: string;
  features: Record<string, unknown>;
}): Entitlements {
  return {
    ...(row.features as Omit<Entitlements, 'plan' | 'state'>),
    plan: row.plan as Entitlements['plan'],
    state: row.state as AccessState,
  };
}
