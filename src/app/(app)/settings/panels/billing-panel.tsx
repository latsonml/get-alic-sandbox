'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';

export function BillingPanel({ plan, planLabel }: { plan: string; planLabel: string }) {
  const isFree = plan === 'free';

  return (
    <div>
      <p className="text-xs text-ink-muted">Current plan</p>
      <div className="mt-1 flex items-center gap-2">
        <p className="text-base font-semibold">{planLabel}</p>
        <Badge variant={isFree ? 'neutral' : 'brand'} className="capitalize">
          {isFree ? 'Free' : plan}
        </Badge>
      </div>
      <p className="mt-2 text-sm text-ink-muted">
        {isFree
          ? 'You’re on the Free plan — live forecasting and your receivables are included. Upgrade to turn on automated chasing and more.'
          : 'Upgrades apply immediately through Stripe.'}
      </p>
      <Link
        href="/upgrade"
        className={cn(buttonVariants({ variant: 'brand', size: 'md' }), 'mt-5')}
      >
        {isFree ? 'See plans' : 'Manage plan'}
      </Link>

      <div className="mt-8 border-t border-stroke pt-6">
        <h2 className="text-sm font-semibold">Invoices</h2>
        <p className="mt-2 text-sm text-ink-muted">
          No invoices yet — receipts appear here after your first payment.
        </p>
      </div>
    </div>
  );
}
