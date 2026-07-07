import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getEntitlements } from '@/lib/entitlements/server';
import type { Entitlements } from '@/lib/entitlements';
import { EMPTY_ANSWERS, type QuestionnaireAnswers } from '@/lib/onboarding';
import { PLANS, PLAN_ORDER } from '../../../supabase/functions/_shared/plans.ts';

export interface OrgContext {
  user: { id: string; email: string; fullName: string };
  org: {
    id: string;
    name: string;
    timezone: string;
    demoMode: boolean;
  };
  role: 'owner' | 'admin' | 'member';
  entitlements: Entitlements;
}

export interface OnboardingGateData {
  onboardingComplete: boolean;
  user: { id: string; email: string; fullName: string };
  orgId: string | null;
  orgName: string | null;
  industry: string | null;
  initialStep: string;
  initialAnswers: QuestionnaireAnswers;
  currentPlan: string;
  integrationsEnabled: boolean;
  connected: { plaid: boolean; quickbooks: boolean };
  plans: {
    id: (typeof PLAN_ORDER)[number];
    name: string;
    tagline: string;
    monthlyPriceCents: number;
    annualPriceCents: number;
    highlights: string[];
  }[];
}

/**
 * Resolves auth + optional org onboarding state for the app layout gate.
 * Does not redirect when the user has no org — the overlay handles step 1.
 */
export const getOnboardingGate = cache(async (): Promise<OnboardingGateData> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const authUser = {
    id: user.id,
    email: user.email ?? '',
    fullName: (user.user_metadata?.full_name as string | undefined) ?? '',
  };

  const plans = PLAN_ORDER.map((id) => ({
    id,
    name: PLANS[id].name,
    tagline: PLANS[id].tagline,
    monthlyPriceCents: PLANS[id].monthlyPriceCents,
    annualPriceCents: PLANS[id].annualPriceCents,
    highlights: PLANS[id].highlights,
  }));

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id, organizations(id, name, industry)')
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return {
      onboardingComplete: false,
      user: authUser,
      orgId: null,
      orgName: null,
      industry: null,
      initialStep: 'company',
      initialAnswers: EMPTY_ANSWERS,
      currentPlan: 'demo',
      integrationsEnabled: false,
      connected: { plaid: false, quickbooks: false },
      plans,
    };
  }

  const org = membership.organizations as unknown as {
    id: string;
    name: string;
    industry: string | null;
  };

  const [{ data: state }, { data: integrations }, entitlements] = await Promise.all([
    supabase
      .from('onboarding_state')
      .select('current_step, answers, completed_at')
      .eq('organization_id', org.id)
      .maybeSingle(),
    supabase.from('integrations').select('provider, status').eq('organization_id', org.id),
    getEntitlements(org.id),
  ]);

  return {
    onboardingComplete: Boolean(state?.completed_at),
    user: authUser,
    orgId: org.id,
    orgName: org.name,
    industry: org.industry,
    initialStep: state?.current_step ?? 'company',
    initialAnswers: {
      ...EMPTY_ANSWERS,
      ...((state?.answers ?? {}) as Partial<QuestionnaireAnswers>),
    },
    currentPlan: entitlements.plan,
    integrationsEnabled: entitlements.integrationsEnabled,
    connected: {
      plaid: (integrations ?? []).some((i) => i.provider === 'plaid' && i.status === 'connected'),
      quickbooks: (integrations ?? []).some(
        (i) => i.provider === 'quickbooks' && i.status === 'connected',
      ),
    },
    plans,
  };
});

/**
 * Per-request org context for the authenticated app. Wrapped in React cache()
 * so the layout and page share one lookup. Redirects handle the two
 * pre-conditions (signed in, has an org).
 */
export const getOrgContext = cache(async (): Promise<OrgContext> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id, role, organizations(id, name, timezone, demo_mode)')
    .limit(1)
    .maybeSingle();
  if (!membership) redirect('/dashboard');

  const org = membership.organizations as unknown as {
    id: string;
    name: string;
    timezone: string;
    demo_mode: boolean;
  };

  const entitlements = await getEntitlements(org.id);

  return {
    user: {
      id: user.id,
      email: user.email ?? '',
      fullName: (user.user_metadata?.full_name as string | undefined) ?? '',
    },
    org: {
      id: org.id,
      name: org.name,
      timezone: org.timezone,
      demoMode: org.demo_mode,
    },
    role: membership.role,
    entitlements,
  };
});
