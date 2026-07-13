'use client';

import { ONBOARDING_STEPS, STEP_LABELS, type OnboardingStep } from '@/lib/onboarding';
import { cn } from '@/lib/utils';

interface OnboardingProgressProps {
  currentStep: OnboardingStep;
  onNavigate?: (step: OnboardingStep) => void;
}

export function OnboardingProgress({ currentStep, onNavigate }: OnboardingProgressProps) {
  const currentIndex = ONBOARDING_STEPS.indexOf(currentStep);

  return (
    <div className="sticky top-0 z-10 shrink-0 border-b border-stroke bg-white pb-4">
      <div className="flex gap-1.5" role="group" aria-label="Onboarding progress">
        {ONBOARDING_STEPS.map((step, index) => {
          const completed = index < currentIndex;
          const current = index === currentIndex;
          const upcoming = index > currentIndex;
          const label = `Step ${index + 1}, ${STEP_LABELS[step]}${completed ? ', completed' : current ? ', current' : ''}`;

          if (completed && onNavigate) {
            return (
              <button
                key={step}
                type="button"
                onClick={() => onNavigate(step)}
                aria-label={label}
                className="h-1 min-w-0 flex-1 rounded-full bg-brand transition-colors duration-200 ease-out hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
              />
            );
          }

          return (
            <div
              key={step}
              role="progressbar"
              aria-label={label}
              aria-valuenow={current ? index + 1 : completed ? 100 : 0}
              aria-valuemin={0}
              aria-valuemax={ONBOARDING_STEPS.length}
              className={cn(
                'h-1 min-w-0 flex-1 rounded-full transition-colors duration-200 ease-out',
                completed && 'bg-brand',
                current && 'bg-ink',
                upcoming && 'bg-stroke',
              )}
            />
          );
        })}
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        Step {currentIndex + 1} of {ONBOARDING_STEPS.length} · {STEP_LABELS[currentStep]}
      </p>
    </div>
  );
}
