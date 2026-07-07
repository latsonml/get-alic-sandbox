import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SetupStep {
  label: string;
  done: boolean;
  href: string;
}

/**
 * Compact setup progress pill — replaces the old "Finish setting up" card.
 * Links straight to the next incomplete step; renders nothing once done.
 */
export function SetupPill({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  if (!next) return null;

  return (
    <Link
      href={next.href}
      aria-label={`Setup, ${done} of ${steps.length} complete, next: ${next.label.toLowerCase()}`}
      className="inline-flex items-center gap-2.5 rounded-full border border-stroke bg-white py-2 pl-3.5 pr-3 text-xs text-ink transition-colors hover:bg-offwhite"
    >
      <span className="flex items-center gap-1" aria-hidden>
        {steps.map((s, i) => (
          <span
            key={i}
            className={cn('h-1 w-2.5 rounded-full', s.done ? 'bg-brand' : 'bg-stroke')}
          />
        ))}
      </span>
      <span aria-hidden>
        Setup {done}/{steps.length} · {next.label}
      </span>
      <ArrowRight className="h-3 w-3 text-ink-muted" aria-hidden />
    </Link>
  );
}
