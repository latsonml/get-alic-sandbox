'use client';

import { useRef } from 'react';
import type { QuestionnaireAnswers } from '@/lib/onboarding';
import { ChipRadioGroup } from '@/components/onboarding/chip-radio-group';
import { Button } from '@/components/ui/button';

interface StepQuestionnaireProps {
  headingId: string;
  answers: QuestionnaireAnswers;
  onChange: (answers: QuestionnaireAnswers) => void;
  onBack: () => void;
  onContinue: () => void;
  validationHint?: string | null;
  loading?: boolean;
}

export function StepQuestionnaire({
  headingId,
  answers,
  onChange,
  onBack,
  onContinue,
  validationHint,
  loading = false,
}: StepQuestionnaireProps) {
  const invoicesRef = useRef<HTMLDivElement>(null);
  const mcaRef = useRef<HTMLDivElement>(null);
  const modelingRef = useRef<HTMLDivElement>(null);

  function handleContinue() {
    if (answers.sendsInvoices === null) {
      invoicesRef.current?.focus();
      onContinue();
      return;
    }
    if (answers.mcaCount === null) {
      mcaRef.current?.focus();
      onContinue();
      return;
    }
    if (answers.modelsHiring === null) {
      modelingRef.current?.focus();
      onContinue();
      return;
    }
    onContinue();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2
          id={headingId}
          tabIndex={-1}
          className="font-display text-2xl tracking-tight text-ink outline-none"
        >
          A few quick questions.
        </h2>
        <p className="mt-2 text-sm text-ink-muted">
          This shapes your forecast and plan suggestion.
        </p>
      </div>

      {validationHint && (
        <p className="text-xs text-ink-muted" role="status">
          {validationHint}
        </p>
      )}

      <div ref={invoicesRef} tabIndex={-1} className="outline-none">
        <ChipRadioGroup
          name="sendsInvoices"
          label="Do you send invoices to customers?"
          options={[
            { label: 'Yes', value: true },
            { label: 'No', value: false },
          ]}
          value={answers.sendsInvoices}
          onChange={(v) => onChange({ ...answers, sendsInvoices: v })}
          columns={2}
        />
      </div>

      <div ref={mcaRef} tabIndex={-1} className="outline-none">
        <ChipRadioGroup
          name="mcaCount"
          label="Any merchant cash advances right now?"
          helperText="We use this to track true payoff cost."
          options={[
            { label: 'None', value: 0 },
            { label: '1', value: 1 },
            { label: '2', value: 2 },
            { label: '3+', value: 3 },
          ]}
          value={answers.mcaCount}
          onChange={(v) => onChange({ ...answers, mcaCount: v })}
          columns={4}
        />
      </div>

      <div ref={modelingRef} tabIndex={-1} className="outline-none">
        <ChipRadioGroup
          name="modelsHiring"
          label="Model hiring or spending decisions?"
          options={[
            { label: 'Yes', value: true },
            { label: 'No', value: false },
          ]}
          value={answers.modelsHiring}
          onChange={(v) => onChange({ ...answers, modelsHiring: v })}
          columns={2}
        />
      </div>

      <div className="flex gap-3 pt-1">
        <Button type="button" variant="secondary" onClick={onBack} disabled={loading}>
          Back
        </Button>
        <Button
          type="button"
          variant="brand"
          size="lg"
          className="min-w-0 flex-1 rounded-full font-mono"
          disabled={loading}
          onClick={handleContinue}
        >
          See my recommendation
        </Button>
      </div>
    </div>
  );
}
