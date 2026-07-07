'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { createClient } from '@/lib/supabase/client';
import type { PlanId } from '@/lib/entitlements';
import {
  EMPTY_ANSWERS,
  ONBOARDING_STEPS,
  clearOnboardingDraft,
  readOnboardingDraft,
  recommendPlan,
  stepIndex,
  writeOnboardingDraft,
  type OnboardingStep,
  type QuestionnaireAnswers,
} from '@/lib/onboarding';
import { DashboardSkeleton } from '@/components/onboarding/dashboard-skeleton';
import { OnboardingModal } from '@/components/onboarding/onboarding-modal';
import { OnboardingPortal } from '@/components/onboarding/onboarding-portal';
import { OnboardingProgress } from '@/components/onboarding/onboarding-progress';
import { openStripeCheckout, type PlanCardData } from '@/components/onboarding/plan-accordion';
import { StepCompany } from '@/components/onboarding/steps/step-company';
import { StepConnect } from '@/components/onboarding/steps/step-connect';
import { StepPlan } from '@/components/onboarding/steps/step-plan';
import { StepQuestionnaire } from '@/components/onboarding/steps/step-questionnaire';
import {
  useFocusTrap,
  useReducedMotion,
  useSupportsBackdropFilter,
} from '@/hooks/use-onboarding-a11y';
import { cn } from '@/lib/utils';

export interface OnboardingOverlayProps {
  user: { id: string; email: string; fullName: string };
  orgId: string | null;
  orgName: string | null;
  industry: string | null;
  initialStep: string;
  initialAnswers: QuestionnaireAnswers;
  currentPlan: string;
  plans: PlanCardData[];
  connected: { plaid: boolean; quickbooks: boolean };
  integrationsEnabled: boolean;
}

export function OnboardingOverlay({
  user,
  orgId: initialOrgId,
  orgName: initialOrgName,
  industry: initialIndustry,
  initialStep,
  initialAnswers,
  currentPlan: initialCurrentPlan,
  plans,
  connected: initialConnected,
  integrationsEnabled: initialIntegrationsEnabled,
}: OnboardingOverlayProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const checkoutSuccess = searchParams.get('checkout') === 'success';
  const headingId = useId();
  const modalRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const supportsBackdrop = useSupportsBackdropFilter();
  useFocusTrap(true, modalRef);

  const draft = typeof window !== 'undefined' ? readOnboardingDraft() : {};

  const [orgId, setOrgId] = useState(initialOrgId);
  const [step, setStep] = useState<OnboardingStep>(() => {
    if (!initialOrgId) return 'company';
    const idx = stepIndex(initialStep);
    return ONBOARDING_STEPS[idx] ?? 'company';
  });
  const [companyName, setCompanyName] = useState(initialOrgName ?? draft.companyName ?? '');
  const [industry, setIndustry] = useState(initialIndustry ?? draft.industry ?? '');
  const [answers, setAnswers] = useState<QuestionnaireAnswers>(initialAnswers);
  const [expandedPlan, setExpandedPlan] = useState<PlanId>(() => recommendPlan(initialAnswers).plan);
  const [currentPlan, setCurrentPlan] = useState(initialCurrentPlan);
  const [connected, setConnected] = useState(initialConnected);
  const [integrationsEnabled, setIntegrationsEnabled] = useState(initialIntegrationsEnabled);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationHint, setValidationHint] = useState<string | null>(null);
  const [waitingForPayment, setWaitingForPayment] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(
    initialCurrentPlan !== 'demo',
  );
  const [exiting, setExiting] = useState(false);
  const [unmounted, setUnmounted] = useState(false);

  const supabaseRef = useRef(createClient());
  const paid = currentPlan !== 'demo';

  // Persist draft for pre-org step 1
  useEffect(() => {
    if (!orgId) {
      writeOnboardingDraft({ companyName, industry });
    }
  }, [orgId, companyName, industry]);

  // Returning from Stripe success URL — show waiting state on plan step
  useEffect(() => {
    if (checkoutSuccess && step === 'plan' && !paid) {
      setWaitingForPayment(true);
    }
  }, [checkoutSuccess, step, paid]);
  useEffect(() => {
    if (paid && step === 'plan' && orgId) {
      setStep('integrations');
    }
  }, [paid, step, orgId]);

  // Payment detection on step 3
  useEffect(() => {
    if (step !== 'plan' || !orgId || paid) return;
    const supabase = supabaseRef.current;
    let stopped = false;

    async function refresh() {
      const res = await fetch('/api/entitlements').catch(() => null);
      if (!res?.ok || stopped) return;
      const body = await res.json();
      if (body.entitlements?.plan && body.entitlements.plan !== 'demo') {
        setCurrentPlan(body.entitlements.plan);
        setIntegrationsEnabled(body.entitlements.integrationsEnabled ?? true);
        setPaymentConfirmed(true);
        setWaitingForPayment(false);
        await supabase
          .from('onboarding_state')
          .update({
            current_step: 'integrations',
            recommended_plan: expandedPlan,
          })
          .eq('organization_id', orgId);
        setStep('integrations');
      }
    }

    const channel = supabase
      .channel(`onboarding-entitlements-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'entitlements',
          filter: `organization_id=eq.${orgId}`,
        },
        refresh,
      )
      .subscribe();
    const interval = window.setInterval(refresh, 5000);

    return () => {
      stopped = true;
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [step, orgId, paid, expandedPlan]);

  const persistStep = useCallback(
    async (next: OnboardingStep, extra: Record<string, unknown> = {}) => {
      if (!orgId) return;
      await supabaseRef.current
        .from('onboarding_state')
        .update({ current_step: next, ...extra })
        .eq('organization_id', orgId);
    },
    [orgId],
  );

  const focusHeading = useCallback(() => {
    window.requestAnimationFrame(() => {
      modalRef.current?.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`)?.focus();
    });
  }, [headingId]);

  useEffect(() => {
    focusHeading();
  }, [step, focusHeading]);

  async function handleCreateWorkspace() {
    setError(null);
    if (!companyName.trim() || !industry.trim()) return;
    setLoading(true);
    const supabase = supabaseRef.current;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
    const { data: org, error: rpcError } = await supabase.rpc('create_organization', {
      p_name: companyName.trim(),
      p_timezone: timezone,
    });
    if (rpcError || !org) {
      setError(rpcError?.message ?? 'Could not create workspace.');
      setLoading(false);
      return;
    }
    await supabase
      .from('organizations')
      .update({ industry: industry.trim() })
      .eq('id', org.id);
    await fetch('/api/forecast/recompute', { method: 'POST' }).catch(() => {});
    clearOnboardingDraft();
    setOrgId(org.id);
    await supabase
      .from('onboarding_state')
      .update({ current_step: 'questionnaire' })
      .eq('organization_id', org.id);
    setStep('questionnaire');
    setLoading(false);
    router.refresh();
  }

  async function handleSaveQuestionnaire() {
    if (
      answers.sendsInvoices === null ||
      answers.mcaCount === null ||
      answers.modelsHiring === null
    ) {
      setValidationHint('Answer each question to continue.');
      return;
    }
    setValidationHint(null);
    setLoading(true);
    const rec = recommendPlan(answers);
    setExpandedPlan(rec.plan);
    await persistStep('plan', { answers, recommended_plan: rec.plan });
    setStep('plan');
    setLoading(false);
  }

  function handlePlanContinue(plan: PlanId) {
    if (!orgId) return;
    setExpandedPlan(plan);
    openStripeCheckout(plan, orgId, user.email);
    setWaitingForPayment(true);
  }

  function handleNavigateBack(target: OnboardingStep) {
    const targetIdx = ONBOARDING_STEPS.indexOf(target);
    const currentIdx = ONBOARDING_STEPS.indexOf(step);
    if (targetIdx >= currentIdx) return;
    setStep(target);
    void persistStep(target);
  }

  async function handleFinish(skipped: boolean) {
    setLoading(true);
    await persistStep('integrations', { completed_at: new Date().toISOString() });
    if (reducedMotion) {
      setUnmounted(true);
      router.refresh();
      return;
    }
    setExiting(true);
    window.setTimeout(() => {
      setUnmounted(true);
      router.refresh();
    }, 450);
  }

  if (unmounted) return null;

  const stepTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.18, ease: 'easeOut' as const };

  return (
    <>
      <div className={cn(!supportsBackdrop && 'blur-[4px]')}>
        <DashboardSkeleton />
      </div>

      <OnboardingPortal exiting={exiting}>
        <OnboardingModal headingId={headingId} exiting={exiting}>
          <div ref={modalRef} className="flex min-h-0 flex-1 flex-col px-7 py-6 max-sm:px-6 max-sm:py-5">
            <OnboardingProgress
              currentStep={step}
              onNavigate={orgId ? handleNavigateBack : undefined}
            />
            <div className="min-h-0 flex-1 pt-5">
              <AnimatePresence mode="wait">
                <motion.div
                  key={step}
                  initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                  transition={stepTransition}
                >
                  {step === 'company' && (
                    <StepCompany
                      headingId={headingId}
                      firstName={user.fullName.split(' ')[0] || null}
                      companyName={companyName}
                      industry={industry}
                      onCompanyNameChange={setCompanyName}
                      onIndustryChange={setIndustry}
                      onSubmit={handleCreateWorkspace}
                      loading={loading}
                      error={error}
                    />
                  )}
                  {step === 'questionnaire' && (
                    <StepQuestionnaire
                      headingId={headingId}
                      answers={answers}
                      onChange={setAnswers}
                      onBack={() => setStep('company')}
                      onContinue={handleSaveQuestionnaire}
                      validationHint={validationHint}
                      loading={loading}
                    />
                  )}
                  {step === 'plan' && (
                    <StepPlan
                      headingId={headingId}
                      answers={answers}
                      plans={plans}
                      expandedPlan={expandedPlan}
                      onExpand={setExpandedPlan}
                      onContinue={handlePlanContinue}
                      onBack={() => setStep('questionnaire')}
                      waitingForPayment={waitingForPayment}
                      paymentConfirmed={paymentConfirmed}
                    />
                  )}
                  {step === 'integrations' && orgId && (
                    <StepConnect
                      headingId={headingId}
                      integrationsEnabled={integrationsEnabled}
                      connected={connected}
                      onFinish={handleFinish}
                      loading={loading}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </OnboardingModal>
      </OnboardingPortal>
    </>
  );
}
