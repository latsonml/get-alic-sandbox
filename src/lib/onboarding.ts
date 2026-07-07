import type { PlanId } from '@/lib/entitlements';

/** Questionnaire answers persisted in onboarding_state.answers (jsonb). */
export interface QuestionnaireAnswers {
  sendsInvoices: boolean | null;
  /** 0 = none, 1–2 = exact count, 3 = 3+ */
  mcaCount: number | null;
  modelsHiring: boolean | null;
}

export const EMPTY_ANSWERS: QuestionnaireAnswers = {
  sendsInvoices: null,
  mcaCount: null,
  modelsHiring: null,
};

export interface PlanRecommendation {
  plan: PlanId;
  why: string;
}

export const ONBOARDING_STEPS = ['company', 'questionnaire', 'plan', 'integrations'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const STEP_LABELS: Record<OnboardingStep, string> = {
  company: 'Your company',
  questionnaire: 'Your business',
  plan: 'Your plan',
  integrations: 'Connect accounts',
};

export function stepIndex(step: string): number {
  const i = ONBOARDING_STEPS.indexOf(step as OnboardingStep);
  return i === -1 ? 0 : i;
}

/** Personalized intro copy for step 3 from questionnaire answers. */
export function composePlanIntro(a: QuestionnaireAnswers): string {
  const parts: string[] = [];
  if (a.sendsInvoices === true) parts.push('you send invoices');
  else if (a.sendsInvoices === false) parts.push("you don't send invoices");

  const mca = a.mcaCount ?? 0;
  if (mca > 0) parts.push(`carry ${mca === 3 ? '3+' : mca} cash advance${mca === 1 ? '' : 's'}`);
  else parts.push('have no active cash advances');

  if (a.modelsHiring) parts.push('want to model hiring and spending');

  const rec = recommendPlan(a);
  const tier =
    rec.plan === 'starter'
      ? 'Starter covers the essentials'
      : rec.plan === 'pro'
        ? 'Pro fits your workflow best'
        : 'Premium gives you room to grow';

  if (parts.length === 0) return `${tier}.`;
  const because =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `Because ${because}, ${tier.toLowerCase()}.`;
}

/**
 * Scored plan recommendation per onboarding overlay spec.
 */
export function recommendPlan(a: QuestionnaireAnswers): PlanRecommendation {
  const mcaCount = a.mcaCount ?? 0;

  if (mcaCount >= 3) {
    return {
      plan: 'premium',
      why: 'Three or more advances need unlimited MCA reconciliation — Premium has you covered.',
    };
  }
  if (mcaCount >= 1 && a.modelsHiring) {
    return {
      plan: 'pro',
      why: 'Pro combines scenario modeling with MCA reconciliation for your advance and hiring plans.',
    };
  }
  return {
    plan: 'starter',
    why: 'Forecasting plus automated invoice chasing covers the essentials — upgrade any time.',
  };
}

export const INDUSTRY_OPTIONS = [
  'Food & beverage',
  'Retail & e-commerce',
  'Professional services',
  'Construction & trades',
  'Health & wellness',
  'Transportation & logistics',
  'Manufacturing',
  'Other',
];

export const ONBOARDING_DRAFT_KEY = 'alic-onboarding-draft';

export interface OnboardingDraft {
  companyName?: string;
  industry?: string;
}

export function readOnboardingDraft(): OnboardingDraft {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ONBOARDING_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as OnboardingDraft) : {};
  } catch {
    return {};
  }
}

export function writeOnboardingDraft(draft: OnboardingDraft) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(draft));
}

export function clearOnboardingDraft() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(ONBOARDING_DRAFT_KEY);
}
