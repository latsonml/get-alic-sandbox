'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { renderTemplate } from '../../../../../supabase/functions/_shared/email-templates.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CopyButton } from '@/components/copy-button';

const SAMPLE_VARS: Record<string, string> = {
  customer_name: 'Blue Bottle Distribution',
  customer_first_name: 'Blue',
  invoice_number: '1042',
  amount_due: '$18,500.00',
  due_date: 'June 4',
  days_overdue: '32',
  requested_date: 'July 11',
  final_date: 'July 13',
  payment_link: 'https://pay.example.com/inv-1042',
  payment_line: ' You can view and pay it here: https://pay.example.com/inv-1042',
  sender_name: 'Jordan Rivera',
  company_name: 'Harbor & Main Coffee',
};

export interface StepRow {
  id: string;
  position: number;
  delay_days: number;
  tone: string;
  subject_template: string;
  body_template: string;
}

function delayLabel(days: number): string {
  if (days < 0) return `${-days} days before due`;
  if (days === 0) return 'On the due date';
  return `${days} days past due`;
}

export function StepEditor({ step }: { step: StepRow }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(step.subject_template);
  const [body, setBody] = useState(step.body_template);
  const [delay, setDelay] = useState(step.delay_days);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);

  const previewSubject = renderTemplate(subject, SAMPLE_VARS);
  const previewBody = renderTemplate(body, SAMPLE_VARS);

  async function save() {
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('chase_steps')
      .update({ subject_template: subject, body_template: body, delay_days: delay })
      .eq('id', step.id);
    setBusy(false);
    if (error) {
      toast.error('Could not save the step.');
      return;
    }
    setEditing(false);
    toast.success('Step saved.');
    router.refresh();
  }

  async function draftWithAi() {
    setDrafting(true);
    const res = await fetch('/api/ai/draft-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseSubject: subject, baseBody: body, tone: step.tone }),
    });
    const data = await res.json().catch(() => ({}));
    setDrafting(false);
    if (res.status === 501) {
      toast.info('AI drafting needs an Anthropic API key — using the template as-is.');
      return;
    }
    if (!res.ok) {
      toast.error('Drafting failed — the template is unchanged.');
      return;
    }
    if (data.subject) setSubject(data.subject);
    if (data.body) setBody(data.body);
    setEditing(true);
    toast.success('Draft ready — review and save.');
  }

  return (
    <div className="rounded-2xl border border-stroke bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft/50 text-xs font-semibold">
            {step.position}
          </span>
          <p className="text-sm font-semibold">{delayLabel(delay)}</p>
          <Badge variant={step.tone === 'final' ? 'danger' : step.tone === 'firm' ? 'warning' : 'neutral'}>
            {step.tone}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <CopyButton text={`Subject: ${previewSubject}\n\n${previewBody}`} label="Copy email" />
          <Button variant="ghost" size="sm" onClick={draftWithAi} disabled={drafting}>
            <Sparkles className="h-3.5 w-3.5" />
            {drafting ? 'Drafting…' : 'Draft with AI'}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing((e) => !e)}>
            {editing ? 'Preview' : 'Edit'}
          </Button>
        </div>
      </div>

      {editing ? (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-3">
            <label className="text-xs font-medium text-ink-muted" htmlFor={`delay-${step.id}`}>
              Days relative to due date
            </label>
            <Input
              id={`delay-${step.id}`}
              type="number"
              className="w-24"
              value={delay}
              onChange={(e) => setDelay(Number(e.target.value))}
            />
          </div>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject template" />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={10}
            aria-label="Body template"
            className="w-full rounded-xl border border-stroke bg-white p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
          <p className="text-xs text-ink-muted">
            Merge variables: {'{customer_name} {customer_first_name} {invoice_number} {amount_due} {due_date} {days_overdue} {payment_link} {payment_line} {sender_name} {company_name}'}
          </p>
          <div className="flex gap-2">
            <Button variant="brand" size="sm" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Save step'}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl bg-offwhite p-4">
          <p className="text-sm font-medium">{previewSubject}</p>
          <p className="mt-2 whitespace-pre-line text-sm text-ink-muted">{previewBody}</p>
        </div>
      )}
    </div>
  );
}
