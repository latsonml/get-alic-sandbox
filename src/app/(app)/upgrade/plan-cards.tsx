'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import type { PlanId } from '@/lib/entitlements';
import { paymentLinkFor } from '@/lib/billing/payment-links';
import { formatCents, cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface PlanCardData {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  highlights: string[];
}

export interface FreePlanData {
  name: string;
  tagline: string;
  highlights: string[];
}

export function PlanCards({
  plans,
  freePlan,
  currentPlan,
  orgId,
  email,
  recommendedPlan,
}: {
  plans: PlanCardData[];
  /** optional Free-tier summary card rendered above the paid plans */
  freePlan?: FreePlanData;
  currentPlan: string;
  orgId: string;
  email: string;
  /** highlights this plan instead of the default "Most popular" (pro) */
  recommendedPlan?: PlanId;
}) {
  const [interval, setInterval] = useState<'month' | 'year'>('month');
  const onFree = currentPlan === 'free';

  return (
    <div>
      {freePlan && (
        <div
          className={cn(
            'mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-6',
            onFree ? 'border-brand' : 'border-stroke',
          )}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold">{freePlan.name}</h3>
              {onFree && <Badge variant="neutral">Current plan</Badge>}
              <span className="money text-sm text-ink-muted">$0</span>
            </div>
            <p className="mt-1 text-sm text-ink-muted">{freePlan.tagline}</p>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
              {freePlan.highlights.map((h) => (
                <li key={h} className="flex items-center gap-1.5 text-sm text-ink-muted">
                  <Check className="h-4 w-4 shrink-0 text-brand" aria-hidden />
                  {h}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="mb-8 flex items-center justify-center">
        <div className="inline-flex rounded-full border border-stroke bg-white p-1">
          {(['month', 'year'] as const).map((iv) => (
            <button
              key={iv}
              onClick={() => setInterval(iv)}
              className={cn(
                'relative rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
                interval === iv ? 'text-ink' : 'text-ink-muted hover:text-ink',
              )}
            >
              {interval === iv && (
                <motion.span
                  layoutId="interval-pill"
                  className="absolute inset-0 rounded-full bg-brand-soft/60"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
              <span className="relative z-10">
                {iv === 'month' ? 'Monthly' : 'Annual · 2 months free'}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {plans.map((plan, i) => {
          const isCurrent = currentPlan === plan.id;
          const featured = recommendedPlan ? plan.id === recommendedPlan : plan.id === 'pro';
          const priceCents =
            interval === 'month' ? plan.monthlyPriceCents : plan.annualPriceCents;
          const link = paymentLinkFor(plan.id, orgId, email);
          return (
            <motion.div
              key={plan.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: i * 0.07, ease: 'easeOut' }}
              className={cn(
                'flex flex-col rounded-2xl border bg-white p-6',
                featured ? 'border-brand shadow-lg shadow-brand/10' : 'border-stroke',
              )}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">{plan.name}</h3>
                {featured && (
                  <Badge variant="brand">{recommendedPlan ? 'Recommended' : 'Most popular'}</Badge>
                )}
                {isCurrent && <Badge variant="neutral">Current plan</Badge>}
              </div>
              <p className="mt-1 text-sm text-ink-muted">{plan.tagline}</p>
              <p className="mt-5">
                <span className="money text-4xl font-semibold tracking-tight">
                  {formatCents(priceCents, { showCents: false })}
                </span>
                <span className="text-sm text-ink-muted">
                  /{interval === 'month' ? 'mo' : 'yr'}
                </span>
              </p>
              <ul className="mt-5 flex-1 space-y-2.5">
                {plan.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-ink" aria-hidden />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
              {isCurrent ? (
                <span
                  className={cn(
                    buttonVariants({ variant: 'secondary', size: 'lg' }),
                    'mt-6 w-full cursor-default opacity-60',
                  )}
                >
                  Current plan
                </span>
              ) : (
                <a
                  href={link ?? '#'}
                  className={cn(
                    buttonVariants({ variant: featured ? 'brand' : 'primary', size: 'lg' }),
                    'mt-6 w-full font-mono text-sm',
                  )}
                >
                  Subscribe to {plan.name}
                </a>
              )}
              {interval === 'year' && !isCurrent && (
                <p className="mt-2 text-center text-[11px] text-ink-muted">
                  Checkout is billed monthly for now — annual billing lands with full Stripe
                  Checkout in Phase 3.
                </p>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
