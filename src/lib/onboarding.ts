export const ONBOARDING_STEPS = ['company', 'integrations'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const STEP_LABELS: Record<OnboardingStep, string> = {
  company: 'Your company',
  integrations: 'Connect accounts',
};

export function stepIndex(step: string): number {
  const i = ONBOARDING_STEPS.indexOf(step as OnboardingStep);
  return i === -1 ? 0 : i;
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
