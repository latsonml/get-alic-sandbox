'use client';

import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { IndustryCombobox } from '@/components/onboarding/industry-combobox';

interface StepCompanyProps {
  headingId: string;
  firstName: string | null;
  companyName: string;
  industry: string;
  onCompanyNameChange: (v: string) => void;
  onIndustryChange: (v: string) => void;
  onSubmit: () => void;
  loading?: boolean;
  error?: string | null;
}

export function StepCompany({
  headingId,
  firstName,
  companyName,
  industry,
  onCompanyNameChange,
  onIndustryChange,
  onSubmit,
  loading = false,
  error,
}: StepCompanyProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="space-y-5"
    >
      <div>
        <h2
          id={headingId}
          tabIndex={-1}
          className="font-display text-2xl tracking-tight text-ink outline-none"
        >
          {firstName ? `Hi ${firstName}.` : 'Hi there.'}
        </h2>
        <p className="mt-2 text-sm text-ink-muted">
          What&apos;s your company called? We&apos;ll load a sample workspace behind this window so
          you can see everything Alic does.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="companyName">Company name</Label>
        <Input
          id="companyName"
          required
          value={companyName}
          onChange={(e) => onCompanyNameChange(e.target.value)}
          placeholder="Riverside Coffee Co."
          disabled={loading}
        />
      </div>

      <IndustryCombobox
        id="industry"
        value={industry}
        onChange={onIndustryChange}
        disabled={loading}
      />

      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="brand"
        size="lg"
        disabled={loading || !companyName.trim() || !industry.trim()}
        className="w-full rounded-full font-mono"
      >
        {loading ? 'Setting up…' : 'Create my workspace'}
      </Button>

      <p className="flex items-center justify-center gap-1.5 text-xs text-ink-muted">
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Sample data only — nothing connects to your bank yet.
      </p>
    </form>
  );
}
