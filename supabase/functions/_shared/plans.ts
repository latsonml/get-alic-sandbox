/**
 * Plan catalog — display metadata and pricing. Feature access itself is
 * defined only in ./entitlements.ts; this file is presentation + Stripe
 * price wiring. All amounts are integer cents, USD.
 */

import type { PlanId } from './entitlements.ts';

export interface PlanDef {
  id: PlanId;
  name: string;
  monthlyPriceCents: number;
  /** annual = 2 months free */
  annualPriceCents: number;
  tagline: string;
  highlights: string[];
}

export const PLANS: Record<PlanId, PlanDef> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    monthlyPriceCents: 4900,
    annualPriceCents: 49000,
    tagline: 'Get paid faster with automated chasing.',
    highlights: [
      'A/R chase sequences that collect for you',
      'A/P push sequences to time your outflows',
      'Financing options ranked by real cost',
      'Everything in Free — live forecasting & receivables',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    monthlyPriceCents: 14900,
    annualPriceCents: 149000,
    tagline: 'Stress-test decisions and reconcile your advances.',
    highlights: [
      'Everything in Starter',
      'Scenario modeling — instant what-ifs on your forecast',
      'MCA reconciliation for up to 2 positions',
      'Recover overpayments from funders',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    monthlyPriceCents: 24900,
    annualPriceCents: 249000,
    tagline: 'Every advance reconciled, every month.',
    highlights: [
      'Everything in Pro',
      'Unlimited MCA positions',
      'Priority support',
    ],
  },
};

export const PLAN_ORDER: PlanId[] = ['starter', 'pro', 'premium'];

/**
 * Display metadata for the Free tier. Free is not a `PlanId` (no Stripe price,
 * no subscription row — feature access resolves to FREE_ENTITLEMENTS). This is
 * presentation only, for the upgrade page's "Current plan" card.
 */
export const FREE_PLAN_DISPLAY = {
  id: 'free' as const,
  name: 'Free',
  monthlyPriceCents: 0,
  annualPriceCents: 0,
  tagline: 'Know your runway, always — no card required.',
  highlights: [
    'Live cash flow forecasting from your bank data',
    'Outstanding & overdue receivables from QuickBooks',
    'Connect Plaid & QuickBooks free',
  ],
};
