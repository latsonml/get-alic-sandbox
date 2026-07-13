import { describe, expect, it } from 'vitest';
import {
  FREE_ENTITLEMENTS,
  DUNNING_GRACE_DAYS,
  canAddMcaPosition,
  entitlementsFromRow,
  entitlementsToRow,
  graceEndsAt,
  resolveEntitlements,
  type Entitlements,
  type PlanId,
  type SubscriptionState,
} from '../supabase/functions/_shared/entitlements.ts';

const NOW = new Date('2026-07-06T12:00:00Z');

function activeSub(plan: PlanId): SubscriptionState {
  return {
    plan,
    status: 'active',
    currentPeriodEnd: '2026-08-06T12:00:00Z',
  };
}

// The full plan × feature matrix. If a plan's access ever changes, this table
// is the one place tests need updating — mirroring the module itself.
const FEATURE_MATRIX: Record<
  PlanId,
  Pick<
    Entitlements,
    | 'forecasting'
    | 'arChase'
    | 'apPush'
    | 'financing'
    | 'scenarios'
    | 'mcaReconciliation'
    | 'mcaPositionsLimit'
    | 'integrationsEnabled'
  >
> = {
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

describe('resolveEntitlements — plan × feature matrix (active subscriptions)', () => {
  for (const [plan, expected] of Object.entries(FEATURE_MATRIX) as [
    PlanId,
    (typeof FEATURE_MATRIX)[PlanId],
  ][]) {
    it(`${plan}: resolves the exact feature set`, () => {
      const ent = resolveEntitlements(activeSub(plan), NOW);
      expect(ent.plan).toBe(plan);
      expect(ent.state).toBe('active');
      expect(ent.readOnly).toBe(false);
      for (const [feature, value] of Object.entries(expected)) {
        expect(ent[feature as keyof Entitlements], `${plan}.${feature}`).toBe(value);
      }
    });
  }
});

describe('resolveEntitlements — free (default, no subscription)', () => {
  it('no subscription at all → free', () => {
    const ent = resolveEntitlements(null, NOW);
    expect(ent).toEqual(FREE_ENTITLEMENTS);
  });

  it('free gets forecasting + live integrations, but chase and paid modules locked', () => {
    const ent = resolveEntitlements(undefined, NOW);
    expect(ent.plan).toBe('free');
    expect(ent.state).toBe('free');
    expect(ent.forecasting).toBe(true);
    expect(ent.integrationsEnabled).toBe(true);
    expect(ent.arChase).toBe(false);
    expect(ent.apPush).toBe(false);
    expect(ent.financing).toBe(false);
    expect(ent.scenarios).toBe(false);
    expect(ent.mcaReconciliation).toBe(false);
    expect(ent.mcaPositionsLimit).toBe(0);
    expect(ent.readOnly).toBe(false);
  });

  for (const status of ['canceled', 'incomplete', 'incomplete_expired', 'paused'] as const) {
    it(`status "${status}" grants no paid access → free`, () => {
      const ent = resolveEntitlements({ ...activeSub('premium'), status }, NOW);
      expect(ent.plan).toBe('free');
      expect(ent.arChase).toBe(false);
      expect(ent.integrationsEnabled).toBe(true);
    });
  }

  it('subscription row without a plan → free', () => {
    const ent = resolveEntitlements(
      { plan: null, status: 'active', currentPeriodEnd: null },
      NOW,
    );
    expect(ent.plan).toBe('free');
  });
});

describe('resolveEntitlements — dunning (failed payments)', () => {
  const failedAt = '2026-07-01T00:00:00Z';

  it('past_due inside the grace window keeps full access with grace state', () => {
    const ent = resolveEntitlements(
      { ...activeSub('pro'), status: 'past_due', paymentFailedAt: failedAt },
      new Date('2026-07-10T00:00:00Z'),
    );
    expect(ent.state).toBe('grace');
    expect(ent.readOnly).toBe(false);
    expect(ent.scenarios).toBe(true);
    expect(ent.integrationsEnabled).toBe(true);
  });

  it('past_due after grace expiry drops to read-only with integrations paused', () => {
    const afterGrace = new Date('2026-07-01T00:00:00Z');
    afterGrace.setUTCDate(afterGrace.getUTCDate() + DUNNING_GRACE_DAYS + 1);
    const ent = resolveEntitlements(
      { ...activeSub('pro'), status: 'past_due', paymentFailedAt: failedAt },
      afterGrace,
    );
    expect(ent.state).toBe('readonly');
    expect(ent.readOnly).toBe(true);
    expect(ent.integrationsEnabled).toBe(false);
    // data stays visible on the plan they paid for
    expect(ent.plan).toBe('pro');
    expect(ent.mcaReconciliation).toBe(true);
  });

  it('unpaid behaves like past_due', () => {
    const ent = resolveEntitlements(
      { ...activeSub('starter'), status: 'unpaid', paymentFailedAt: failedAt },
      new Date('2026-07-02T00:00:00Z'),
    );
    expect(ent.state).toBe('grace');
  });

  it('explicit gracePeriodEndsAt overrides the computed default', () => {
    const sub: SubscriptionState = {
      ...activeSub('premium'),
      status: 'past_due',
      paymentFailedAt: failedAt,
      gracePeriodEndsAt: '2026-07-03T00:00:00Z',
    };
    expect(resolveEntitlements(sub, new Date('2026-07-02T00:00:00Z')).state).toBe('grace');
    expect(resolveEntitlements(sub, new Date('2026-07-04T00:00:00Z')).state).toBe('readonly');
  });

  it('past_due with no failure timestamps at all → read-only (fail safe)', () => {
    const ent = resolveEntitlements({ ...activeSub('pro'), status: 'past_due' }, NOW);
    expect(ent.state).toBe('readonly');
  });

  it('graceEndsAt computes failedAt + grace days', () => {
    const end = graceEndsAt({ ...activeSub('pro'), status: 'past_due', paymentFailedAt: failedAt });
    expect(end?.toISOString()).toBe('2026-07-15T00:00:00.000Z');
  });
});

describe('canAddMcaPosition — limit gating', () => {
  it('starter: feature locked regardless of count', () => {
    const ent = resolveEntitlements(activeSub('starter'), NOW);
    expect(canAddMcaPosition(ent, 0)).toEqual({ allowed: false, reason: 'feature_locked' });
  });

  it('pro: allows up to 2 positions, then upgrade prompt', () => {
    const ent = resolveEntitlements(activeSub('pro'), NOW);
    expect(canAddMcaPosition(ent, 0).allowed).toBe(true);
    expect(canAddMcaPosition(ent, 1).allowed).toBe(true);
    expect(canAddMcaPosition(ent, 2)).toEqual({ allowed: false, reason: 'limit_reached' });
  });

  it('premium: unlimited', () => {
    const ent = resolveEntitlements(activeSub('premium'), NOW);
    expect(canAddMcaPosition(ent, 500).allowed).toBe(true);
  });

  it('free: MCA reconciliation is feature-locked', () => {
    expect(canAddMcaPosition(FREE_ENTITLEMENTS, 0)).toEqual({
      allowed: false,
      reason: 'feature_locked',
    });
  });

  it('read-only (dunning expired): blocked even under the limit', () => {
    const ent = resolveEntitlements(
      { ...activeSub('premium'), status: 'unpaid', paymentFailedAt: '2026-01-01T00:00:00Z' },
      NOW,
    );
    expect(canAddMcaPosition(ent, 0)).toEqual({ allowed: false, reason: 'read_only' });
  });
});

describe('persistence round-trip', () => {
  it('entitlementsToRow / entitlementsFromRow is lossless for every plan', () => {
    const states: (SubscriptionState | null)[] = [
      null,
      activeSub('starter'),
      activeSub('pro'),
      activeSub('premium'),
      { ...activeSub('pro'), status: 'past_due', paymentFailedAt: '2026-07-01T00:00:00Z' },
    ];
    for (const sub of states) {
      const ent = resolveEntitlements(sub, NOW);
      expect(entitlementsFromRow(entitlementsToRow(ent))).toEqual(ent);
    }
  });

  it('unlimited limit serializes as null (JSON-safe), not Infinity', () => {
    const row = entitlementsToRow(resolveEntitlements(activeSub('premium'), NOW));
    expect(row.features.mcaPositionsLimit).toBeNull();
    expect(JSON.parse(JSON.stringify(row)).features.mcaPositionsLimit).toBeNull();
  });
});
