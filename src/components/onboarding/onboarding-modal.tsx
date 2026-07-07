'use client';

import { cn } from '@/lib/utils';

interface OnboardingModalProps {
  children: React.ReactNode;
  headingId: string;
  exiting?: boolean;
  className?: string;
}

export function OnboardingModal({
  children,
  headingId,
  exiting = false,
  className,
}: OnboardingModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      className={cn(
        'flex w-full flex-col overflow-y-auto border border-stroke bg-white',
        'max-h-[calc(100vh-48px)] max-sm:h-full max-sm:max-h-none',
        'max-sm:min-h-full max-sm:rounded-none max-sm:border-0',
        'max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)]',
        'sm:max-w-[430px] sm:rounded-2xl',
        'transition-[opacity,transform] duration-[450ms] ease-out',
        exiting && 'scale-[0.98] opacity-0',
        className,
      )}
    >
      {children}
    </div>
  );
}
