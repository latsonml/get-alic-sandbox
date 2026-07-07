'use client';

import { Check } from 'lucide-react';
import type { PlanId } from '@/lib/entitlements';
import { paymentLinkFor } from '@/lib/billing/payment-links';
import { formatCents } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface PlanCardData {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  highlights: string[];
}

interface PlanAccordionProps {
  plans: PlanCardData[];
  recommendedPlan: PlanId;
  expandedPlan: PlanId;
  onExpand: (plan: PlanId) => void;
  onContinue: (plan: PlanId) => void;
  waitingForPayment?: boolean;
  disabled?: boolean;
}

export function PlanAccordion({
  plans,
  recommendedPlan,
  expandedPlan,
  onExpand,
  onContinue,
  waitingForPayment = false,
  disabled = false,
}: PlanAccordionProps) {
  return (
    <div className="space-y-2">
      {plans.map((plan) => {
        const expanded = expandedPlan === plan.id;
        const recommended = plan.id === recommendedPlan;

        if (!expanded) {
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => onExpand(plan.id)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-stroke bg-white px-4 py-3 text-left transition-colors hover:bg-offwhite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{plan.name}</p>
                <p className="truncate text-xs text-ink-muted">{plan.tagline}</p>
              </div>
              <p className="shrink-0 text-sm font-medium text-ink">
                {formatCents(plan.monthlyPriceCents, { showCents: false })}
                <span className="text-xs font-normal text-ink-muted">/mo</span>
              </p>
            </button>
          );
        }

        return (
          <div key={plan.id} className="rounded-xl border-2 border-brand bg-white px-4 py-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-ink">{plan.name}</p>
                {recommended && (
                  <span className="rounded-full bg-brand-soft/60 px-2 py-0.5 text-[11px] font-medium text-ink">
                    Recommended
                  </span>
                )}
              </div>
              <p className="shrink-0 text-right">
                <span className="text-2xl font-semibold tracking-tight text-ink">
                  {formatCents(plan.monthlyPriceCents, { showCents: false })}
                </span>
                <span className="text-xs text-ink-muted">/mo</span>
              </p>
            </div>
            <ul className="mt-3 space-y-1.5">
              {plan.highlights.slice(0, 3).map((h) => (
                <li key={h} className="flex items-start gap-2 text-xs text-ink-muted">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
                  {h}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="brand"
              size="lg"
              disabled={disabled || waitingForPayment}
              className="mt-4 w-full rounded-full font-mono"
              onClick={() => onContinue(plan.id)}
            >
              {waitingForPayment ? 'Waiting for payment…' : `Continue with ${plan.name}`}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export function openStripeCheckout(plan: PlanId, orgId: string, email: string) {
  const link = paymentLinkFor(plan, orgId, email);
  if (link) window.open(link, '_blank', 'noopener,noreferrer');
}
