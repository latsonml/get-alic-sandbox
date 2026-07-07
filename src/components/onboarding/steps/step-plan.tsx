'use client';

import type { PlanId } from '@/lib/entitlements';
import { composePlanIntro, recommendPlan, type QuestionnaireAnswers } from '@/lib/onboarding';
import { PlanAccordion, type PlanCardData } from '@/components/onboarding/plan-accordion';
import { Button } from '@/components/ui/button';

interface StepPlanProps {
  headingId: string;
  answers: QuestionnaireAnswers;
  plans: PlanCardData[];
  expandedPlan: PlanId;
  onExpand: (plan: PlanId) => void;
  onContinue: (plan: PlanId) => void;
  onBack: () => void;
  waitingForPayment?: boolean;
  paymentConfirmed?: boolean;
}

export function StepPlan({
  headingId,
  answers,
  plans,
  expandedPlan,
  onExpand,
  onContinue,
  onBack,
  waitingForPayment = false,
  paymentConfirmed = false,
}: StepPlanProps) {
  const rec = recommendPlan(answers);
  const intro = composePlanIntro(answers);

  return (
    <div className="space-y-5">
      <div>
        <h2
          id={headingId}
          tabIndex={-1}
          className="font-display text-2xl tracking-tight text-ink outline-none"
        >
          Pick your plan.
        </h2>
        <p className="mt-2 text-sm text-ink-muted">{intro}</p>
      </div>

      {paymentConfirmed && (
        <p className="rounded-lg bg-brand-soft/40 px-3 py-2 text-sm text-ink" role="status">
          Payment confirmed — one more step.
        </p>
      )}

      {waitingForPayment && !paymentConfirmed && (
        <p className="rounded-lg bg-offwhite px-3 py-2 text-sm text-ink-muted" role="status">
          Complete checkout in the Stripe tab — this screen updates automatically.
        </p>
      )}

      <PlanAccordion
        plans={plans}
        recommendedPlan={rec.plan}
        expandedPlan={expandedPlan}
        onExpand={onExpand}
        onContinue={onContinue}
        waitingForPayment={waitingForPayment}
        disabled={waitingForPayment}
      />

      <div className="flex items-center gap-3">
        <Button type="button" variant="secondary" onClick={onBack} disabled={waitingForPayment}>
          Back
        </Button>
      </div>
    </div>
  );
}
