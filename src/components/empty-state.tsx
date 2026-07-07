import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Real empty states with a next step — no dead ends. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  ctaLabel,
  ctaHref,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  ctaLabel?: string;
  ctaHref?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stroke bg-white px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft/50">
        <Icon className="h-6 w-6 text-ink" aria-hidden />
      </div>
      <h3 className="mt-4 text-base font-semibold">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-ink-muted">{body}</p>
      {ctaLabel && ctaHref && (
        <Link href={ctaHref} className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'mt-6')}>
          {ctaLabel}
        </Link>
      )}
    </div>
  );
}
